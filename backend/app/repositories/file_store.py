"""Where PDF bytes live. Data access only: no rules about what a valid PDF is.

Files are named by a random key, never by anything the user typed, so a
filename like "../../etc/passwd" can never reach the filesystem.
"""

import os
import secrets
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import BinaryIO, Protocol

import httpx

from app.core.config import Settings

CHUNK_SIZE = 1024 * 1024  # copy 1 MiB at a time, so a 100 MB upload never sits in memory


class StoreLimitExceededError(Exception):
    """Raised by save() when the stream is longer than max_bytes. Nothing is kept."""


@dataclass(frozen=True)
class StoredFile:
    key: str
    size_bytes: int


class FileStore(Protocol):
    def save(self, stream: BinaryIO, *, max_bytes: int) -> StoredFile: ...

    def delete(self, key: str) -> None: ...

    def path(self, key: str) -> Path: ...


class LocalFileStore:
    """Files on local disk (a Docker named volume in production).

    Layout: <root>/<first 2 chars of key>/<key>.pdf. The two-character folder
    keeps any one directory from holding thousands of files.
    """

    def __init__(self, root: Path) -> None:
        self._root = root

    def save(self, stream: BinaryIO, *, max_bytes: int) -> StoredFile:
        key = secrets.token_hex(16)
        final_path = self._path(key)
        final_path.parent.mkdir(parents=True, exist_ok=True)
        partial_path = final_path.with_suffix(".partial")

        size = 0
        try:
            with partial_path.open("wb") as out:
                while chunk := stream.read(CHUNK_SIZE):
                    size += len(chunk)
                    if size > max_bytes:
                        raise StoreLimitExceededError
                    out.write(chunk)
            # Rename is atomic: readers see the whole file or no file, never half of one.
            os.replace(partial_path, final_path)
        except BaseException:
            partial_path.unlink(missing_ok=True)
            raise
        return StoredFile(key=key, size_bytes=size)

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def path(self, key: str) -> Path:
        return self._path(key)

    def _path(self, key: str) -> Path:
        if not key.isalnum():  # keys are hex; anything else is a bug or an attack
            raise ValueError(f"Invalid storage key: {key!r}")
        return self._root / key[:2] / f"{key}.pdf"


class FileStoreUnavailableError(Exception):
    """The remote store refused or failed a request. Nothing is kept on a failed save."""


class SupabaseFileStore:
    """Files in a private Supabase Storage bucket, for hosts whose disk is wiped.

    Every file also goes through a LocalFileStore used as a cache: uploads are
    written there first (so the size limit and partial-file clean-up work exactly
    as they do locally), and downloads are kept there so path() can hand
    FileResponse a real file, with byte ranges, like the local store does.
    The cache may vanish at any time; the bucket is the source of truth.
    """

    def __init__(self, client: httpx.Client, bucket: str, cache: LocalFileStore) -> None:
        # client carries the project URL and secret key; see build_file_store.
        self._client = client
        self._bucket = bucket
        self._cache = cache

    def save(self, stream: BinaryIO, *, max_bytes: int) -> StoredFile:
        stored = self._cache.save(stream, max_bytes=max_bytes)
        try:
            with self._cache.path(stored.key).open("rb") as body:
                response = self._client.post(
                    self._object_url(stored.key),
                    content=body,
                    headers={"Content-Type": "application/pdf", "x-upsert": "false"},
                )
            self._raise_for_status(response, "upload")
        except BaseException:
            self._cache.delete(stored.key)
            raise
        return stored

    def delete(self, key: str) -> None:
        response = self._client.delete(self._object_url(key))
        if response.status_code not in (400, 404):  # already gone: not an error
            self._raise_for_status(response, "delete")
        self._cache.delete(key)

    def path(self, key: str) -> Path:
        cached = self._cache.path(key)
        if cached.exists():
            return cached

        cached.parent.mkdir(parents=True, exist_ok=True)
        # A unique name per download, so two requests for the same file never
        # write into each other's half-finished copy.
        partial = cached.with_suffix(f".{secrets.token_hex(4)}.partial")
        try:
            with self._client.stream("GET", self._object_url(key)) as response:
                self._raise_for_status(response, "download")
                with partial.open("wb") as out:
                    for chunk in response.iter_bytes(CHUNK_SIZE):
                        out.write(chunk)
            os.replace(partial, cached)
        finally:
            partial.unlink(missing_ok=True)
        return cached

    def _object_url(self, key: str) -> str:
        if not key.isalnum():  # same rule as the local store
            raise ValueError(f"Invalid storage key: {key!r}")
        return f"/storage/v1/object/{self._bucket}/{key[:2]}/{key}.pdf"

    @staticmethod
    def _raise_for_status(response: httpx.Response, action: str) -> None:
        if response.is_success:
            return
        response.read()
        raise FileStoreUnavailableError(
            f"Supabase Storage {action} failed with {response.status_code}: {response.text[:200]}"
        )


# A 50 MB PDF over a slow link to the storage host takes a while.
SUPABASE_TIMEOUT = httpx.Timeout(300.0, connect=10.0)


@lru_cache
def _supabase_client(base_url: str, secret_key: str) -> httpx.Client:
    """One connection pool for the whole process, reused across requests."""
    return httpx.Client(
        base_url=base_url.rstrip("/"),
        headers=supabase_auth_headers(secret_key),
        timeout=SUPABASE_TIMEOUT,
    )


def supabase_auth_headers(secret_key: str) -> dict[str, str]:
    """New secret keys (sb_secret_...) are not JWTs and go only in the apikey header;
    Supabase rejects them as a Bearer token. A legacy service_role key is a JWT and
    goes in both."""
    if secret_key.startswith("sb_"):
        return {"apikey": secret_key}
    return {"apikey": secret_key, "Authorization": f"Bearer {secret_key}"}


def build_file_store(settings: Settings) -> FileStore:
    """The store the settings ask for. Fails at once if Supabase is half-configured."""
    local = LocalFileStore(Path(settings.storage_dir))
    if settings.file_store == "local":
        return local
    if settings.file_store == "supabase":
        if not settings.supabase_url or not settings.supabase_secret_key:
            raise ValueError("FILE_STORE=supabase needs SUPABASE_URL and SUPABASE_SECRET_KEY.")
        client = _supabase_client(settings.supabase_url, settings.supabase_secret_key)
        return SupabaseFileStore(client, settings.supabase_bucket, local)
    raise ValueError(f"Unknown FILE_STORE {settings.file_store!r}; use 'local' or 'supabase'.")
