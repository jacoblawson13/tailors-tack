import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    NoteNotFoundError,
    NoteProjectRequiredError,
    PatternNotFoundError,
    ProjectNotFoundError,
)
from app.models.note import Note, NoteSort
from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern
from app.models.types import utc_now
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.user_repository import UserRepository
from app.services.note_service import NoteService


def _user(db: Session, name: str) -> User:
    return UserRepository(db).add(
        User(username=name, email=f"{name}@example.com", password_hash="x")
    )


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def other(db_session: Session) -> User:
    return _user(db_session, "other")


@pytest.fixture
def pattern(db_session: Session, owner: User) -> Pattern:
    return PatternRepository(db_session).add(
        Pattern(
            owner_id=owner.id,
            title="Chloe Dress",
            file_key="k1",
            file_size_bytes=1,
            original_filename="p.pdf",
        )
    )


@pytest.fixture
def service(db_session: Session) -> NoteService:
    return NoteService(db_session)


def _all(service: NoteService, owner: User, pattern: Pattern) -> list[str]:
    page = service.list(
        owner,
        pattern.id,
        page_number=None,
        q=None,
        sort=NoteSort.CREATED_AT,
        page=1,
        page_size=25,
    )
    return [n.body for n in page.items]


def _create_project_note(
    service: NoteService, owner: User, pattern: Pattern, *, page_number: int, body: str
) -> Note:
    existing = service._db.scalars(
        select(ProjectPattern).where(ProjectPattern.pattern_id == pattern.id)
    ).first()
    if existing is None:
        project = _project_with(service._db, owner, pattern, name="Default project")
        project_id = project.id
    else:
        project_id = existing.project_id
    return service.create(
        owner, pattern.id, page_number=page_number, body=body, project_id=project_id
    )


# --- Create ----------------------------------------------------------------------


def test_create_saves_the_page_and_text(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=4, body="Ease the sleeve cap")

    assert note.id is not None
    assert (note.pattern_id, note.page_number, note.body) == (pattern.id, 4, "Ease the sleeve cap")
    assert note.is_deleted is False
    assert note.created_at.tzinfo is not None


def test_create_on_another_users_pattern_is_refused_as_not_found(
    service: NoteService, db_session: Session, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError) as caught:
        service.create(other, pattern.id, page_number=1, body="Mine now")

    assert caught.value.code == "pattern_not_found"
    assert db_session.scalars(select(Note)).all() == []


def test_create_on_a_pattern_in_recently_deleted_is_refused_as_not_found(
    service: NoteService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    pattern.deleted_at = utc_now()
    db_session.commit()

    with pytest.raises(PatternNotFoundError):
        _create_project_note(service, owner, pattern, page_number=1, body="Too late")


# --- Read ------------------------------------------------------------------------


def test_list_on_another_users_pattern_is_refused_as_not_found(
    service: NoteService, owner: User, other: User, pattern: Pattern
) -> None:
    _create_project_note(service, owner, pattern, page_number=1, body="Private")

    with pytest.raises(PatternNotFoundError):
        _all(service, other, pattern)


def test_notes_are_hidden_while_their_pattern_is_deleted_and_back_after_restore(
    service: NoteService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    _create_project_note(service, owner, pattern, page_number=1, body="Keep me")

    pattern.deleted_at = utc_now()
    db_session.commit()
    with pytest.raises(PatternNotFoundError):
        _all(service, owner, pattern)

    pattern.deleted_at = None
    db_session.commit()
    assert _all(service, owner, pattern) == ["Keep me"]


def test_get_another_users_note_is_refused_as_not_found(
    service: NoteService, owner: User, other: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=1, body="Private")

    with pytest.raises(PatternNotFoundError):
        service.get(other, pattern.id, note.id)


def test_get_a_missing_note_says_note_not_found(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(NoteNotFoundError) as caught:
        service.get(owner, pattern.id, 999)

    assert caught.value.code == "note_not_found"


# --- Edit ------------------------------------------------------------------------


def test_edit_replaces_the_text_and_keeps_the_page(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=4, body="First try")

    edited = service.edit(owner, pattern.id, note.id, "Second try worked")

    assert (edited.page_number, edited.body) == (4, "Second try worked")
    assert service.get(owner, pattern.id, note.id).body == "Second try worked"


def test_edit_another_users_note_is_refused_and_changes_nothing(
    service: NoteService, owner: User, other: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=1, body="Original")

    with pytest.raises(PatternNotFoundError):
        service.edit(other, pattern.id, note.id, "Hijacked")

    assert service.get(owner, pattern.id, note.id).body == "Original"


def test_a_deleted_note_cannot_be_edited(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=1, body="Original")
    service.delete(owner, pattern.id, note.id)

    with pytest.raises(NoteNotFoundError):
        service.edit(owner, pattern.id, note.id, "Back again")


# --- Delete ----------------------------------------------------------------------


def test_delete_hides_the_note_but_keeps_the_pattern_and_other_notes(
    service: NoteService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    gone = _create_project_note(service, owner, pattern, page_number=1, body="Gone")
    _create_project_note(service, owner, pattern, page_number=1, body="Kept")

    service.delete(owner, pattern.id, gone.id)

    with pytest.raises(NoteNotFoundError):
        service.get(owner, pattern.id, gone.id)
    assert _all(service, owner, pattern) == ["Kept"]
    assert db_session.get(Pattern, pattern.id) is not None
    # Soft delete: the row is still there, flagged.
    row = db_session.get(Note, gone.id)
    assert row is not None
    assert row.is_deleted is True


def test_deleting_twice_says_note_not_found(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=1, body="Once")
    service.delete(owner, pattern.id, note.id)

    with pytest.raises(NoteNotFoundError):
        service.delete(owner, pattern.id, note.id)


def test_delete_another_users_note_is_refused_and_keeps_it(
    service: NoteService, owner: User, other: User, pattern: Pattern
) -> None:
    note = _create_project_note(service, owner, pattern, page_number=1, body="Private")

    with pytest.raises(PatternNotFoundError):
        service.delete(other, pattern.id, note.id)

    assert service.get(owner, pattern.id, note.id).body == "Private"


# --- Pattern notes and project notes (backlog item 7) ------------------------------


@pytest.fixture
def project(db_session: Session, owner: User, pattern: Pattern) -> Project:
    return _project_with(db_session, owner, pattern, name="Project One")


def _project_with(db: Session, owner: User, pattern: Pattern, *, name: str) -> Project:
    """A project of hers with this one pattern filed under it."""
    repo = ProjectRepository(db)
    project = repo.add(Project(owner_id=owner.id, name=name))
    repo.file(ProjectPattern(project_id=project.id, pattern_id=pattern.id))
    return project


def test_new_note_without_a_project_is_rejected(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(NoteProjectRequiredError):
        service.create(owner, pattern.id, page_number=3, body="No context")


def test_a_note_with_a_project_belongs_to_that_project_and_its_page(
    service: NoteService, owner: User, pattern: Pattern, project: Project
) -> None:
    note = service.create(
        owner, pattern.id, page_number=3, body="Only this make", project_id=project.id
    )

    assert (note.project_id, note.page_number) == (project.id, 3)
    assert note.origin_project_name == "Project One"


def test_a_note_cannot_use_a_project_its_pattern_is_not_filed_under(
    service: NoteService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    sweater = PatternRepository(db_session).add(
        Pattern(
            owner_id=owner.id,
            title="Sarah Sweater",
            file_key="k2",
            file_size_bytes=1,
            original_filename="s.pdf",
        )
    )
    sweater_project = _project_with(db_session, owner, sweater, name="Wool sweater")

    with pytest.raises(ProjectNotFoundError) as caught:
        service.create(
            owner, pattern.id, page_number=1, body="Wrong pattern", project_id=sweater_project.id
        )

    assert caught.value.code == "project_not_found"
    assert db_session.scalars(select(Note)).all() == []


def test_list_for_a_missing_project_says_project_not_found(
    service: NoteService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(ProjectNotFoundError):
        service.list(
            owner,
            pattern.id,
            page_number=None,
            project_id=999,
            q=None,
            sort=NoteSort.CREATED_AT,
            page=1,
            page_size=25,
        )


def test_editing_a_project_note_keeps_it_with_its_project(
    service: NoteService, owner: User, pattern: Pattern, project: Project
) -> None:
    note = service.create(owner, pattern.id, page_number=2, body="Old", project_id=project.id)

    edited = service.edit(owner, pattern.id, note.id, "New")

    assert (edited.body, edited.project_id, edited.page_number) == ("New", project.id, 2)


def test_unfiling_does_not_hide_pdf_notes_or_erase_origin(
    service: NoteService, db_session: Session, owner: User, pattern: Pattern, project: Project
) -> None:
    note = service.create(owner, pattern.id, page_number=1, body="Keep me", project_id=project.id)
    relation = db_session.get(ProjectPattern, (project.id, pattern.id))
    assert relation is not None
    db_session.delete(relation)
    db_session.commit()
    assert _all(service, owner, pattern) == ["Keep me"]
    assert service.get(owner, pattern.id, note.id).origin_project_name == "Project One"
