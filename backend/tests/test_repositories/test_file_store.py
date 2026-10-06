import io
from pathlib import Path

import pytest

from app.repositories.file_store import LocalFileStore, StoreLimitExceededError
from tests.conftest import stored_files


def test_save_writes_bytes_under_a_random_key(tmp_path: Path) -> None:
    store = LocalFileStore(tmp_path)

    stored = store.save(io.BytesIO(b"%PDF-hello"), max_bytes=100)

    assert stored.size_bytes == 10
    assert (tmp_path / stored.key[:2] / f"{stored.key}.pdf").read_bytes() == b"%PDF-hello"
    assert len(stored.key) == 32 and stored.key.isalnum()
    assert stored_files(tmp_path) == [tmp_path / stored.key[:2] / f"{stored.key}.pdf"]


def test_two_saves_never_share_a_key(tmp_path: Path) -> None:
    store = LocalFileStore(tmp_path)

    first = store.save(io.BytesIO(b"a"), max_bytes=10)
    second = store.save(io.BytesIO(b"a"), max_bytes=10)

    assert first.key != second.key


def test_file_exactly_at_the_limit_is_accepted(tmp_path: Path) -> None:
    stored = LocalFileStore(tmp_path).save(io.BytesIO(b"x" * 50), max_bytes=50)

    assert stored.size_bytes == 50


def test_file_over_the_limit_is_refused_and_nothing_is_left(tmp_path: Path) -> None:
    with pytest.raises(StoreLimitExceededError):
        LocalFileStore(tmp_path).save(io.BytesIO(b"x" * 51), max_bytes=50)

    assert stored_files(tmp_path) == []


def test_delete_removes_the_file_and_tolerates_a_missing_one(tmp_path: Path) -> None:
    store = LocalFileStore(tmp_path)
    stored = store.save(io.BytesIO(b"x"), max_bytes=10)

    store.delete(stored.key)
    store.delete(stored.key)  # already gone: not an error

    assert stored_files(tmp_path) == []


@pytest.mark.parametrize("key", ["../../etc/passwd", "ab/cd", "", "a.b"])
def test_keys_that_could_escape_the_store_are_rejected(tmp_path: Path, key: str) -> None:
    with pytest.raises(ValueError, match="Invalid storage key"):
        LocalFileStore(tmp_path).delete(key)
