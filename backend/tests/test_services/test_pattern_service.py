import io
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    AlreadyAvailableOfflineError,
    DuplicatePatternTitleError,
    FileTooLargeError,
    NotAPdfError,
    NotAvailableOfflineError,
    PatternNotDeletedError,
    PatternNotFoundError,
    PdfNotAloneError,
)
from app.models.clip import Clip
from app.models.note import Note
from app.models.pattern import RECENTLY_DELETED_DAYS, Pattern, PatternSort
from app.models.stroke import Stroke
from app.models.types import utc_now
from app.models.user import User
from app.models.whiteboard import Whiteboard
from app.repositories.file_store import LocalFileStore
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.pattern_service import MAX_UPLOAD_BYTES, IncomingFile, PatternService
from tests.conftest import HEIC_PHOTO, MINIMAL_PDF, pdf_pages, photo, stored_files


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
        owner,
        title=title,
        designer=designer,
        files=[IncomingFile(filename, io.BytesIO(content))],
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


# --- Photos become one PDF -----------------------------------------------------


@pytest.fixture
def roomy(db_session: Session, storage_dir: Path) -> PatternService:
    """A PDF made from photos is a few KB, more than the 1 KB `service` allows."""
    return PatternService(db_session, LocalFileStore(storage_dir), max_upload_bytes=1024 * 1024)


def _upload_files(service: PatternService, owner: User, *files: tuple[str, bytes]) -> Pattern:
    return service.upload(
        owner,
        title="Photos",
        designer=None,
        files=[IncomingFile(name, io.BytesIO(data)) for name, data in files],
    )


def test_one_photo_is_stored_as_a_one_page_pdf_named_after_it(
    roomy: PatternService, owner: User, storage_dir: Path
) -> None:
    pattern = _upload_files(roomy, owner, ("IMG_1234.HEIC", HEIC_PHOTO))

    [stored] = stored_files(storage_dir)
    assert len(pdf_pages(stored.read_bytes())) == 1
    assert pattern.original_filename == "IMG_1234.pdf"
    assert pattern.file_size_bytes == stored.stat().st_size


def test_several_photos_are_stored_as_one_pdf_a_page_each_in_order(
    roomy: PatternService, owner: User, storage_dir: Path, db_session: Session
) -> None:
    pattern = _upload_files(
        roomy,
        owner,
        ("front.jpg", photo(40, 30, "JPEG")),
        ("back.png", photo(30, 60, "PNG")),
        ("sleeve.heic", HEIC_PHOTO),
    )

    [stored] = stored_files(storage_dir)
    pages = pdf_pages(stored.read_bytes())
    assert [picture.size for _, _, picture in pages] == [(40, 30), (30, 60), (64, 48)]
    assert pattern.original_filename == "front.pdf"
    assert db_session.scalar(select(func.count()).select_from(Pattern)) == 1


def test_a_pdf_with_photos_is_refused_and_nothing_is_written(
    roomy: PatternService, owner: User, storage_dir: Path
) -> None:
    with pytest.raises(PdfNotAloneError) as refused:
        _upload_files(roomy, owner, ("a.jpg", photo(image_format="JPEG")), ("b.pdf", MINIMAL_PDF))

    assert refused.value.code == "pdf_not_alone"
    assert stored_files(storage_dir) == []


def test_two_pdfs_are_refused(roomy: PatternService, owner: User) -> None:
    with pytest.raises(PdfNotAloneError):
        _upload_files(roomy, owner, ("a.pdf", MINIMAL_PDF), ("b.pdf", MINIMAL_PDF))


def test_a_non_photo_among_photos_is_refused_by_its_name(
    roomy: PatternService, owner: User, storage_dir: Path
) -> None:
    with pytest.raises(NotAPdfError) as refused:
        _upload_files(roomy, owner, ("a.png", photo()), ("notes.txt", b"hello"))

    assert refused.value.detail.startswith("notes.txt is not a PDF or a photo.")
    assert stored_files(storage_dir) == []


def test_an_upload_with_no_files_is_refused(roomy: PatternService, owner: User) -> None:
    with pytest.raises(NotAPdfError):
        _upload_files(roomy, owner)


def test_photos_over_the_limit_together_are_refused_before_converting(
    db_session: Session, storage_dir: Path, owner: User
) -> None:
    first, second = photo(40, 30), photo(30, 40)
    limit = len(first) + len(second) - 1
    service = PatternService(db_session, LocalFileStore(storage_dir), max_upload_bytes=limit)

    with pytest.raises(FileTooLargeError) as refused:
        _upload_files(service, owner, ("a.png", first), ("b.png", second))

    assert refused.value.detail == f"Files can be at most {limit // (1024 * 1024)} MB."
    assert stored_files(storage_dir) == []


def test_a_pdf_made_from_photos_that_comes_out_over_the_limit_is_refused(
    db_session: Session, storage_dir: Path, owner: User
) -> None:
    # HEIC is compact; the same picture stored as JPEG in a PDF can be larger.
    limit = len(HEIC_PHOTO)
    service = PatternService(db_session, LocalFileStore(storage_dir), max_upload_bytes=limit)

    with pytest.raises(FileTooLargeError):
        _upload_files(service, owner, ("a.heic", HEIC_PHOTO))

    assert stored_files(storage_dir) == []


def test_duplicate_title_applies_to_photos_too(roomy: PatternService, owner: User) -> None:
    _upload_files(roomy, owner, ("a.png", photo()))

    with pytest.raises(DuplicatePatternTitleError):
        _upload_files(roomy, owner, ("a.png", photo()))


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


def test_update_reading_position_saves_page(
    service: PatternService,
    owner: User,
    db_session: Session,
) -> None:
    pattern = _upload(service, owner)

    updated = service.update_reading_position(owner, pattern.id, 12)

    assert updated.last_viewed_page == 12

    db_session.expire_all()
    saved = PatternRepository(db_session).get_for_owner(owner.id, pattern.id)
    assert saved is not None
    assert saved.last_viewed_page == 12


def test_update_reading_position_replaces_previous_page(
    service: PatternService,
    owner: User,
) -> None:
    pattern = _upload(service, owner)

    service.update_reading_position(owner, pattern.id, 4)
    updated = service.update_reading_position(owner, pattern.id, 19)

    assert updated.last_viewed_page == 19


def test_update_reading_position_cannot_update_another_owners_pattern(
    service: PatternService,
    owner: User,
    other: User,
) -> None:
    theirs = _upload(service, other)

    with pytest.raises(PatternNotFoundError) as refused:
        service.update_reading_position(owner, theirs.id, 8)

    assert refused.value.code == "pattern_not_found"


def test_update_reading_position_is_independent_per_pattern(
    service: PatternService,
    owner: User,
) -> None:
    first = _upload(service, owner, title="First")
    second = _upload(service, owner, title="Second")

    service.update_reading_position(owner, first.id, 6)
    service.update_reading_position(owner, second.id, 21)

    assert first.last_viewed_page == 6
    assert second.last_viewed_page == 21


def test_list_returns_only_own_patterns(service: PatternService, owner: User, other: User) -> None:
    _upload(service, owner, title="Mine")
    _upload(service, other, title="Theirs")

    page = service.list(owner, q=None, sort=PatternSort.TITLE, page=1, page_size=25)

    assert [p.title for p in page.items] == ["Mine"]


# --- Recently Deleted ----------------------------------------------------------


def _deleted_days_ago(db: Session, pattern: Pattern, days: float) -> None:
    """Pretend she deleted it `days` ago."""
    pattern.deleted_at = utc_now() - timedelta(days=days)
    db.commit()


def _recently_deleted(service: PatternService, owner: User) -> list[str]:
    page = service.list(owner, q=None, sort=PatternSort.TITLE, page=1, page_size=25, deleted=True)
    return [p.title for p in page.items]


def _count(db: Session, model: type[object]) -> int:
    return db.scalar(select(func.count()).select_from(model)) or 0


def test_waiting_period_matches_the_team_rule() -> None:
    assert RECENTLY_DELETED_DAYS == 30


def test_delete_moves_pattern_to_recently_deleted_and_keeps_everything(
    service: PatternService, owner: User, storage_dir: Path, db_session: Session
) -> None:
    pattern = _upload(service, owner)

    service.delete(owner, pattern.id)

    with pytest.raises(PatternNotFoundError):
        service.get(owner, pattern.id)
    assert service.list(owner, q=None, sort=PatternSort.TITLE, page=1, page_size=25).total == 0
    assert _recently_deleted(service, owner) == ["Sarah Sweater"]
    assert pattern.deleted_at is not None
    assert len(stored_files(storage_dir)) == 1
    assert _count(db_session, Whiteboard) == 1


def test_delete_of_another_users_or_a_deleted_pattern_is_not_found(
    service: PatternService, owner: User, other: User
) -> None:
    theirs = _upload(service, other)
    mine = _upload(service, owner)
    service.delete(owner, mine.id)

    for pattern_id in (theirs.id, mine.id):
        with pytest.raises(PatternNotFoundError) as refused:
            service.delete(owner, pattern_id)
        assert refused.value.code == "pattern_not_found"
    assert theirs.deleted_at is None


def test_purge_at_is_derived_from_deleted_at_and_not_stored(
    service: PatternService, owner: User, db_session: Session
) -> None:
    pattern = _upload(service, owner)
    assert pattern.purge_at is None

    service.delete(owner, pattern.id)
    assert pattern.deleted_at is not None

    assert pattern.purge_at == pattern.deleted_at + timedelta(days=30)
    assert "purge_at" not in Pattern.__table__.columns
    assert not db_session.dirty


def test_restore_brings_back_the_pattern_with_its_clips(
    service: PatternService, owner: User, db_session: Session
) -> None:
    pattern = _upload(service, owner)
    db_session.add(Clip(pattern_id=pattern.id, page_number=1, x=0, y=0, width=0.5, height=0.5))
    db_session.commit()
    service.delete(owner, pattern.id)

    restored = service.restore(owner, pattern.id)

    assert restored.deleted_at is None
    assert service.get(owner, pattern.id) is restored
    assert _recently_deleted(service, owner) == []
    assert _count(db_session, Clip) == 1


def test_restore_of_a_pattern_in_her_library_is_refused(
    service: PatternService, owner: User
) -> None:
    pattern = _upload(service, owner)

    with pytest.raises(PatternNotDeletedError) as refused:
        service.restore(owner, pattern.id)

    assert refused.value.code == "pattern_not_deleted"


def test_restore_works_until_the_thirty_days_are_up(
    service: PatternService, owner: User, db_session: Session
) -> None:
    almost = _upload(service, owner, title="Almost")
    expired = _upload(service, owner, title="Expired")
    _deleted_days_ago(db_session, almost, 29.99)
    _deleted_days_ago(db_session, expired, 30)

    assert _recently_deleted(service, owner) == ["Almost"]
    assert service.restore(owner, almost.id).deleted_at is None
    with pytest.raises(PatternNotFoundError):
        service.restore(owner, expired.id)


def test_restore_of_another_users_deleted_pattern_is_not_found(
    service: PatternService, owner: User, other: User
) -> None:
    theirs = _upload(service, other)
    service.delete(other, theirs.id)

    with pytest.raises(PatternNotFoundError):
        service.restore(owner, theirs.id)
    assert _recently_deleted(service, owner) == []


def test_upload_may_reuse_a_deleted_patterns_title(service: PatternService, owner: User) -> None:
    old = _upload(service, owner, title="Chloe")
    service.delete(owner, old.id)

    new = _upload(service, owner, title="Chloe")

    assert new.id != old.id


def test_restore_is_refused_when_its_title_is_taken(service: PatternService, owner: User) -> None:
    old = _upload(service, owner, title="Chloe")
    service.delete(owner, old.id)
    _upload(service, owner, title="Chloe")

    with pytest.raises(DuplicatePatternTitleError) as refused:
        service.restore(owner, old.id)

    assert refused.value.code == "duplicate_title"
    assert old.deleted_at is not None


def test_restore_under_a_new_title(service: PatternService, owner: User) -> None:
    old = _upload(service, owner, title="Chloe")
    service.delete(owner, old.id)
    _upload(service, owner, title="Chloe")

    restored = service.restore(owner, old.id, title="Chloe (old)")

    assert restored.title == "Chloe (old)"
    assert restored.deleted_at is None


def test_delete_forever_removes_row_file_and_clips(
    service: PatternService, owner: User, storage_dir: Path, db_session: Session
) -> None:
    pattern = _upload(service, owner)
    db_session.add(Clip(pattern_id=pattern.id, page_number=1, x=0, y=0, width=0.5, height=0.5))
    db_session.commit()
    service.delete(owner, pattern.id)

    service.delete_forever(owner, pattern.id)

    assert stored_files(storage_dir) == []
    for model in (Pattern, Clip, Whiteboard):
        assert _count(db_session, model) == 0
    with pytest.raises(PatternNotFoundError):
        service.restore(owner, pattern.id)


def test_delete_forever_removes_the_patterns_notes(
    service: PatternService, owner: User, db_session: Session
) -> None:
    pattern = _upload(service, owner)
    db_session.add(Note(pattern_id=pattern.id, page_number=1, body="Ease the sleeve cap"))
    db_session.commit()
    service.delete(owner, pattern.id)

    service.delete_forever(owner, pattern.id)

    assert _count(db_session, Note) == 0


def test_delete_forever_removes_the_lines_drawn_on_the_pattern(
    service: PatternService, owner: User, db_session: Session
) -> None:
    pattern = _upload(service, owner)
    db_session.add(
        Stroke(
            pattern_id=pattern.id,
            page_number=1,
            points=[[0.1, 0.2]],
            color="#000000",
            width=0.004,
        )
    )
    db_session.commit()
    service.delete(owner, pattern.id)

    service.delete_forever(owner, pattern.id)

    assert _count(db_session, Stroke) == 0


def test_delete_forever_of_a_pattern_in_her_library_is_refused(
    service: PatternService, owner: User, storage_dir: Path
) -> None:
    pattern = _upload(service, owner)

    with pytest.raises(PatternNotDeletedError):
        service.delete_forever(owner, pattern.id)

    assert len(stored_files(storage_dir)) == 1


def test_delete_forever_of_another_users_pattern_is_not_found(
    service: PatternService, owner: User, other: User, storage_dir: Path
) -> None:
    theirs = _upload(service, other)
    service.delete(other, theirs.id)

    with pytest.raises(PatternNotFoundError):
        service.delete_forever(owner, theirs.id)

    assert len(stored_files(storage_dir)) == 1


def test_remove_expired_clears_every_users_expired_patterns_only(
    service: PatternService,
    owner: User,
    other: User,
    storage_dir: Path,
    db_session: Session,
) -> None:
    live = _upload(service, owner, title="Live")
    recent = _upload(service, owner, title="Recent")
    mine = _upload(service, owner, title="Mine")
    theirs = _upload(service, other, title="Theirs")
    _deleted_days_ago(db_session, recent, 29)
    _deleted_days_ago(db_session, mine, 30)
    _deleted_days_ago(db_session, theirs, 45)

    removed = service.remove_expired()

    assert removed == 2
    remaining = db_session.scalars(select(Pattern.title).order_by(Pattern.title)).all()
    assert remaining == ["Live", "Recent"]
    assert len(stored_files(storage_dir)) == 2
    assert live.deleted_at is None


def test_remove_expired_with_nothing_expired_removes_nothing(
    service: PatternService, owner: User, storage_dir: Path
) -> None:
    pattern = _upload(service, owner)
    service.delete(owner, pattern.id)

    assert service.remove_expired() == 0
    assert service.remove_expired(now=utc_now() + timedelta(days=30)) == 1
    assert stored_files(storage_dir) == []


# --- Make available offline (Sprint 4 item 8) ----------------------------------------


def test_make_available_offline_then_remove_download(
    service: PatternService, owner: User, db_session: Session
) -> None:
    pattern = _upload(service, owner)

    service.make_available_offline(owner, pattern.id)
    db_session.expire_all()
    assert db_session.get(Pattern, pattern.id).available_offline is True  # type: ignore[union-attr]

    service.remove_download(owner, pattern.id)
    db_session.expire_all()
    assert db_session.get(Pattern, pattern.id).available_offline is False  # type: ignore[union-attr]


def test_make_available_offline_refuses_one_already_offline(
    service: PatternService, owner: User
) -> None:
    pattern = _upload(service, owner)
    service.make_available_offline(owner, pattern.id)

    with pytest.raises(AlreadyAvailableOfflineError):
        service.make_available_offline(owner, pattern.id)


def test_remove_download_refuses_one_not_offline(service: PatternService, owner: User) -> None:
    pattern = _upload(service, owner)

    with pytest.raises(NotAvailableOfflineError):
        service.remove_download(owner, pattern.id)


def test_someone_elses_pattern_is_not_found_for_offline(
    service: PatternService, owner: User, other: User
) -> None:
    pattern = _upload(service, owner)

    with pytest.raises(PatternNotFoundError):
        service.make_available_offline(other, pattern.id)
