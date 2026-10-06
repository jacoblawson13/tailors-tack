import io
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    DuplicatePatternTitleError,
    FileTooLargeError,
    NotAPdfError,
    PatternNotFoundError,
)
from app.models.pattern import Pattern, PatternSort
from app.models.user import User
from app.repositories.file_store import LocalFileStore
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.pattern_service import MAX_UPLOAD_BYTES, PatternService
from tests.conftest import MINIMAL_PDF, stored_files


@pytest.fixture
def owner(db_session: Session) -> User:
    return UserRepository(db_session).add(
        User(username="sarah", email="sarah@example.com", password_hash="x")
    )


@pytest.fixture
def other(db_session: Session) -> User:
    return UserRepository(db_session).add(
        User(username="other", email="other@example.com", password_hash="x")
    )


@pytest.fixture
def service(db_session: Session, storage_dir: Path) -> PatternService:
    return PatternService(db_session, LocalFileStore(storage_dir), max_upload_bytes=1024)


def _upload(
    service: PatternService,
    owner: User,
    title: str = "Sarah Sweater",
    content: bytes = MINIMAL_PDF,
    filename: str | None = "sarah.pdf",
    designer: str | None = None,
) -> Pattern:
    return service.upload(
        owner, title=title, designer=designer, filename=filename, stream=io.BytesIO(content)
    )


def test_limit_matches_the_product_owner_rule() -> None:
    assert MAX_UPLOAD_BYTES == 100 * 1024 * 1024


# --- Successful upload ---------------------------------------------------------


def test_upload_saves_file_and_row(
    service: PatternService, owner: User, storage_dir: Path, db_session: Session
) -> None:
    pattern = _upload(service, owner, designer="Elliott Makes")

    files = stored_files(storage_dir)
    assert len(files) == 1
    assert files[0].read_bytes() == MINIMAL_PDF
    assert files[0].stem == pattern.file_key
    stored = db_session.scalars(select(Pattern)).one()
    assert (stored.title, stored.designer, stored.owner_id) == (
        "Sarah Sweater",
        "Elliott Makes",
        owner.id,
    )
    assert stored.file_size_bytes == len(MINIMAL_PDF)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("sarah.pdf", "sarah.pdf"),
        ("C:\\Users\\Sarah\\Downloads\\Chloe.pdf", "Chloe.pdf"),
        ("/Users/sarah/Chloe.pdf", "Chloe.pdf"),
        ("../../etc/passwd", "passwd"),
        (None, "pattern.pdf"),
        ("", "pattern.pdf"),
    ],
)
def test_original_filename_keeps_only_the_name_for_display(
    service: PatternService, owner: User, raw: str | None, expected: str
) -> None:
    assert _upload(service, owner, filename=raw).original_filename == expected


def test_pdf_marker_after_a_few_junk_bytes_is_accepted(
    service: PatternService, owner: User
) -> None:
    pattern = _upload(service, owner, content=b"\xef\xbb\xbf\n" + MINIMAL_PDF)

    assert pattern.id is not None


# --- Duplicate titles (business rule) ------------------------------------------


def test_duplicate_title_is_refused_and_no_file_is_written(
    service: PatternService, owner: User, storage_dir: Path
) -> None:
    _upload(service, owner, title="Chloe")

    with pytest.raises(DuplicatePatternTitleError) as refused:
        _upload(service, owner, title="Chloe")

    assert refused.value.code == "duplicate_title"
    assert len(stored_files(storage_dir)) == 1


def test_title_differing_only_in_case_is_allowed(service: PatternService, owner: User) -> None:
    """Product owner: duplicates are exact matches only."""
    _upload(service, owner, title="Chloe")

    assert _upload(service, owner, title="chloe").title == "chloe"


def test_same_title_is_allowed_for_different_users(
    service: PatternService, owner: User, other: User
) -> None:
    _upload(service, owner, title="Chloe")

    assert _upload(service, other, title="Chloe").owner_id == other.id


def test_if_database_refuses_the_row_the_file_is_removed(
    service: PatternService,
    owner: User,
    storage_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two uploads with the same title can both pass the check before either is saved.

    The unique constraint stops the second. Its file must not be left behind.
    """
    _upload(service, owner, title="Chloe")
    monkeypatch.setattr(PatternRepository, "title_exists_for_owner", lambda *_: False)

    with pytest.raises(IntegrityError):
        _upload(service, owner, title="Chloe")

    assert len(stored_files(storage_dir)) == 1


# --- File checks ---------------------------------------------------------------


@pytest.mark.parametrize(
    "content",
    [
        b"",  # empty
        b"PK\x03\x04 this is a zip file",
        b"\x89PNG\r\n\x1a\n",
        b"x" * 1024 + b"%PDF-1.7",  # marker beyond the first 1 KiB
    ],
)
def test_non_pdf_is_refused_and_nothing_is_written(
    service: PatternService, owner: User, storage_dir: Path, content: bytes
) -> None:
    with pytest.raises(NotAPdfError) as refused:
        _upload(service, owner, content=content)

    assert refused.value.code == "not_a_pdf"
    assert stored_files(storage_dir) == []


def test_file_at_the_limit_is_accepted(service: PatternService, owner: User) -> None:
    content = MINIMAL_PDF + b"x" * (1024 - len(MINIMAL_PDF))

    assert _upload(service, owner, content=content).file_size_bytes == 1024


def test_file_over_the_limit_is_refused_and_nothing_is_left(
    service: PatternService, owner: User, storage_dir: Path, db_session: Session
) -> None:
    content = MINIMAL_PDF + b"x" * (1025 - len(MINIMAL_PDF))

    with pytest.raises(FileTooLargeError) as refused:
        _upload(service, owner, content=content)

    assert refused.value.code == "file_too_large"
    assert stored_files(storage_dir) == []
    assert db_session.scalars(select(Pattern)).all() == []


# --- Reading -------------------------------------------------------------------


def test_get_returns_own_pattern(service: PatternService, owner: User) -> None:
    pattern = _upload(service, owner)

    assert service.get(owner, pattern.id) is pattern


def test_get_reports_another_users_pattern_as_not_found(
    service: PatternService, owner: User, other: User
) -> None:
    theirs = _upload(service, other)

    with pytest.raises(PatternNotFoundError) as refused:
        service.get(owner, theirs.id)

    assert refused.value.code == "pattern_not_found"


def test_list_returns_only_own_patterns(service: PatternService, owner: User, other: User) -> None:
    _upload(service, owner, title="Mine")
    _upload(service, other, title="Theirs")

    page = service.list(owner, q=None, sort=PatternSort.TITLE, page=1, page_size=25)

    assert [p.title for p in page.items] == ["Mine"]
