import io
from pathlib import Path

import httpx
import pytest

from app.core.config import Settings
from app.repositories.file_store import (
    FileStoreUnavailableError,
    LocalFileStore,
    StoreLimitExceededError,
    SupabaseFileStore,
    build_file_store,
    supabase_auth_headers,
)
from tests.conftest import stored_files

SECRET = "sb_secret_test"


class FakeBucket:
    """Just enough of Supabase Storage's object API, held in memory."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.requests: list[httpx.Request] = []
        self.fail_with: int | None = None

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.fail_with is not None:
            return httpx.Response(self.fail_with, json={"error": "boom"})
        assert request.headers["apikey"] == SECRET
        prefix = "/storage/v1/object/patterns/"
        assert request.url.path.startswith(prefix)
        name = request.url.path.removeprefix(prefix)

        if request.method == "POST":
            self.objects[name] = request.read()
            return httpx.Response(200, json={"Key": f"patterns/{name}"})
        if name not in self.objects:
            return httpx.Response(400, json={"statusCode": "404", "error": "not_found"})
        if request.method == "GET":
            return httpx.Response(200, content=self.objects[name])
        if request.method == "DELETE":
            del self.objects[name]
            return httpx.Response(200, json={"message": "Successfully deleted"})
        return httpx.Response(405)


@pytest.fixture
def bucket() -> FakeBucket:
    return FakeBucket()


@pytest.fixture
def cache_dir(tmp_path: Path) -> Path:
    return tmp_path / "cache"


@pytest.fixture
def store(bucket: FakeBucket, cache_dir: Path) -> SupabaseFileStore:
    client = httpx.Client(
        base_url="https://project.supabase.co",
        headers=supabase_auth_headers(SECRET),
        transport=httpx.MockTransport(bucket.handle),
    )
    return SupabaseFileStore(client, "patterns", LocalFileStore(cache_dir))


def test_save_uploads_the_bytes_to_the_bucket(store: SupabaseFileStore, bucket: FakeBucket) -> None:
    stored = store.save(io.BytesIO(b"%PDF-hello"), max_bytes=100)

    assert stored.size_bytes == 10
    assert bucket.objects == {f"{stored.key[:2]}/{stored.key}.pdf": b"%PDF-hello"}
    upload = bucket.requests[0]
    assert upload.headers["content-type"] == "application/pdf"
    assert upload.headers["x-upsert"] == "false"


def test_file_over_the_limit_is_never_uploaded(
    store: SupabaseFileStore, bucket: FakeBucket, cache_dir: Path
) -> None:
    with pytest.raises(StoreLimitExceededError):
        store.save(io.BytesIO(b"x" * 51), max_bytes=50)

    assert bucket.requests == []
    assert stored_files(cache_dir) == []


def test_failed_upload_raises_and_keeps_nothing(
    store: SupabaseFileStore, bucket: FakeBucket, cache_dir: Path
) -> None:
    bucket.fail_with = 500

    with pytest.raises(FileStoreUnavailableError, match="upload failed with 500"):
        store.save(io.BytesIO(b"%PDF-hello"), max_bytes=100)

    assert stored_files(cache_dir) == []


def test_path_downloads_a_file_missing_from_the_cache_once(
    store: SupabaseFileStore, bucket: FakeBucket, cache_dir: Path
) -> None:
    stored = store.save(io.BytesIO(b"%PDF-hello"), max_bytes=100)
    # The server slept and its disk was wiped: only the bucket still has the file.
    store_cache = LocalFileStore(cache_dir)
    store_cache.delete(stored.key)

    first = store.path(stored.key)
    second = store.path(stored.key)

    assert first == second
    assert first.read_bytes() == b"%PDF-hello"
    downloads = [r for r in bucket.requests if r.method == "GET"]
    assert len(downloads) == 1
    assert stored_files(cache_dir) == [first]


def test_path_of_a_file_the_bucket_lacks_raises_and_leaves_no_partial(
    store: SupabaseFileStore, cache_dir: Path
) -> None:
    with pytest.raises(FileStoreUnavailableError, match="download failed with 400"):
        store.path("ab" * 16)

    assert stored_files(cache_dir) == []


def test_delete_removes_the_file_everywhere_and_tolerates_a_missing_one(
    store: SupabaseFileStore, bucket: FakeBucket, cache_dir: Path
) -> None:
    stored = store.save(io.BytesIO(b"x"), max_bytes=10)

    store.delete(stored.key)
    store.delete(stored.key)  # already gone: not an error

    assert bucket.objects == {}
    assert stored_files(cache_dir) == []


def test_delete_raises_when_the_bucket_fails(
    store: SupabaseFileStore, bucket: FakeBucket, cache_dir: Path
) -> None:
    stored = store.save(io.BytesIO(b"x"), max_bytes=10)
    bucket.fail_with = 503

    with pytest.raises(FileStoreUnavailableError, match="delete failed with 503"):
        store.delete(stored.key)

    # Still cached, so the pattern keeps opening until the delete is retried.
    assert len(stored_files(cache_dir)) == 1


@pytest.mark.parametrize("key", ["../../etc/passwd", "ab/cd", "", "a.b"])
def test_keys_that_could_escape_the_bucket_are_rejected(
    store: SupabaseFileStore, bucket: FakeBucket, key: str
) -> None:
    with pytest.raises(ValueError, match="Invalid storage key"):
        store.delete(key)

    assert bucket.requests == []


def make_settings(tmp_path: Path, **overrides: str) -> Settings:
    values = {
        "database_url": "sqlite://",
        "environment": "test",
        "session_cookie_secure": False,
        "storage_dir": str(tmp_path),
    } | overrides
    return Settings(**values)  # type: ignore[arg-type]


def test_build_file_store_is_local_by_default(tmp_path: Path) -> None:
    assert isinstance(build_file_store(make_settings(tmp_path)), LocalFileStore)


def test_build_file_store_uses_supabase_when_configured(tmp_path: Path) -> None:
    settings = make_settings(
        tmp_path,
        file_store="supabase",
        supabase_url="https://project.supabase.co",
        supabase_secret_key=SECRET,
    )

    assert isinstance(build_file_store(settings), SupabaseFileStore)


def test_build_file_store_refuses_supabase_without_its_settings(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="needs SUPABASE_URL and SUPABASE_SECRET_KEY"):
        build_file_store(make_settings(tmp_path, file_store="supabase"))


def test_build_file_store_refuses_an_unknown_store(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="Unknown FILE_STORE 's3'"):
        build_file_store(make_settings(tmp_path, file_store="s3"))


def test_new_secret_key_goes_only_in_the_apikey_header() -> None:
    # sb_secret_ keys are not JWTs; sent as a Bearer token they are refused.
    assert supabase_auth_headers("sb_secret_abc") == {"apikey": "sb_secret_abc"}


def test_legacy_service_role_key_goes_in_both_headers() -> None:
    legacy = "eyJhbGciOiJIUzI1NiJ9.service_role.sig"

    assert supabase_auth_headers(legacy) == {
        "apikey": legacy,
        "Authorization": f"Bearer {legacy}",
    }
