"""Where PDF bytes live. Data access only: no rules about what a valid PDF is.

Files are named by a random key, never by anything the user typed, so a
filename like "../../etc/passwd" can never reach the filesystem.
"""

import os
import secrets
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Protocol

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
