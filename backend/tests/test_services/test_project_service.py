from datetime import timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    AlreadyAvailableOfflineError,
    NotAvailableOfflineError,
    PatternAlreadyInProjectError,
    PatternNotFoundError,
    PatternNotInProjectError,
    ProjectNotFoundError,
)
from app.models.note import Note, NoteSort
from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern, ProjectPatternSort, ProjectSort
from app.models.types import utc_now
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.note_service import NoteService
from app.services.project_service import ProjectService


def _user(db: Session, name: str) -> User:
    return UserRepository(db).add(
        User(username=name, email=f"{name}@example.com", password_hash="x")
    )


def _pattern(db: Session, owner: User, title: str) -> Pattern:
    return PatternRepository(db).add(
        Pattern(
            owner_id=owner.id,
            title=title,
            file_key=f"k{title.encode().hex()}{owner.id}",
            file_size_bytes=1,
            original_filename="p.pdf",
        )
    )


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def other(db_session: Session) -> User:
    return _user(db_session, "other")


@pytest.fixture
def pattern(db_session: Session, owner: User) -> Pattern:
    return _pattern(db_session, owner, "Chloe Dress")


@pytest.fixture
def service(db_session: Session) -> ProjectService:
    return ProjectService(db_session)


def _names_for(service: ProjectService, owner: User, pattern: Pattern) -> list[str]:
    page = service.list_for_pattern(
        owner, pattern.id, q=None, sort=ProjectSort.CREATED_AT, page=1, page_size=25
    )
    return [f.project.name for f in page.items]


def _titles_in(service: ProjectService, owner: User, project: Project) -> list[str]:
    page = service.list_patterns(
        owner, project.id, q=None, sort=ProjectPatternSort.CREATED_AT, page=1, page_size=25
    )
    return [f.pattern.title for f in page.items]


# --- Projects of her own ---------------------------------------------------------


def test_create_saves_a_project_without_project_wide_fabric(
    service: ProjectService, owner: User
) -> None:
    project = service.create(owner, name="Summer outfit")

    assert project.id is not None
    assert (project.owner_id, project.name, project.legacy_fabric_pending) == (
        owner.id,
        "Summer outfit",
        None,
    )
    assert project.created_at.tzinfo is not None


def test_get_another_users_project_says_project_not_found(
    service: ProjectService, owner: User, other: User
) -> None:
    project = service.create(owner, name="Private")

    with pytest.raises(ProjectNotFoundError) as caught:
        service.get(other, project.id)

    assert caught.value.code == "project_not_found"
    assert service.get(owner, project.id).name == "Private"


def test_list_returns_only_her_projects(service: ProjectService, owner: User, other: User) -> None:
    service.create(owner, name="Mine")
    service.create(other, name="Theirs")

    page = service.list(owner, q=None, sort=ProjectSort.CREATED_AT, page=1, page_size=25)

    assert [p.name for p in page.items] == ["Mine"]


# --- Filing patterns under projects (business rules) ------------------------------


def test_one_project_can_hold_several_patterns_each_at_its_own_size(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    skirt = _pattern(db_session, owner, "Gathered Skirt")
    outfit = service.create(owner, name="Summer outfit")

    service.file_pattern(owner, outfit.id, pattern.id, size="12")
    service.file_pattern(owner, outfit.id, skirt.id, size="14")

    assert _titles_in(service, owner, outfit) == ["Chloe Dress", "Gathered Skirt"]
    assert service.get_filed(owner, outfit.id, skirt.id).size == "14"


def test_one_pattern_can_be_in_several_projects(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    linen = service.create(owner, name="Linen")
    wool = service.create(owner, name="Wool")

    service.file_pattern(owner, linen.id, pattern.id, size="12")
    service.file_pattern(owner, wool.id, pattern.id, size="14")

    assert _names_for(service, owner, pattern) == ["Linen", "Wool"]


def test_filing_the_same_pattern_twice_is_refused(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = service.create(owner, name="Outfit")
    service.file_pattern(owner, outfit.id, pattern.id, size="12")

    with pytest.raises(PatternAlreadyInProjectError) as caught:
        service.file_pattern(owner, outfit.id, pattern.id, size="14")

    assert caught.value.code == "pattern_already_in_project"
    assert service.get_filed(owner, outfit.id, pattern.id).size == "12"


def test_filing_another_users_pattern_is_refused_as_not_found(
    service: ProjectService, db_session: Session, owner: User, other: User, pattern: Pattern
) -> None:
    theirs = service.create(other, name="Theirs")

    with pytest.raises(PatternNotFoundError) as caught:
        service.file_pattern(other, theirs.id, pattern.id, size=None)

    assert caught.value.code == "pattern_not_found"
    assert db_session.scalars(select(ProjectPattern)).all() == []


def test_filing_into_another_users_project_is_refused_as_not_found(
    service: ProjectService, owner: User, other: User, pattern: Pattern
) -> None:
    theirs = service.create(other, name="Theirs")

    with pytest.raises(ProjectNotFoundError):
        service.file_pattern(owner, theirs.id, pattern.id, size=None)


def test_filing_a_pattern_in_recently_deleted_is_refused_as_not_found(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = service.create(owner, name="Outfit")
    pattern.deleted_at = utc_now()
    db_session.commit()

    with pytest.raises(PatternNotFoundError):
        service.file_pattern(owner, outfit.id, pattern.id, size=None)


def test_a_deleted_pattern_leaves_its_projects_and_comes_back_on_restore(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = service.create(owner, name="Outfit")
    service.file_pattern(owner, outfit.id, pattern.id, size=None)

    pattern.deleted_at = utc_now()
    db_session.commit()
    assert _titles_in(service, owner, outfit) == []

    pattern.deleted_at = None
    db_session.commit()
    assert _titles_in(service, owner, outfit) == ["Chloe Dress"]


# --- Taking a pattern out of a project ---------------------------------------------


def test_unfiling_keeps_the_pattern_and_the_project(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = service.create(owner, name="Outfit")
    service.file_pattern(owner, outfit.id, pattern.id, size=None)

    service.unfile_pattern(owner, outfit.id, pattern.id)

    assert _titles_in(service, owner, outfit) == []
    assert service.get(owner, outfit.id).name == "Outfit"
    assert PatternRepository(db_session).get_for_owner(owner.id, pattern.id) is pattern


def test_unfiling_a_pattern_not_in_the_project_says_so(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    outfit = service.create(owner, name="Outfit")

    with pytest.raises(PatternNotInProjectError) as caught:
        service.unfile_pattern(owner, outfit.id, pattern.id)

    assert caught.value.code == "pattern_not_in_project"


def test_unfiling_preserves_visible_pdf_notes_and_their_project_origin(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    notes = NoteService(db_session)
    outfit = service.create(owner, name="Outfit")
    service.file_pattern(owner, outfit.id, pattern.id, size=None)
    original = notes.create(owner, pattern.id, page_number=1, body="Mine", project_id=outfit.id)
    assert original.origin_project_name == "Outfit"

    service.unfile_pattern(owner, outfit.id, pattern.id)

    assert _note_bodies(notes, owner, pattern) == ["Mine"]
    # The existing note is readable, not merely retained in the database.
    visible = notes.get(owner, pattern.id, original.id)
    assert (visible.id, visible.body, visible.project_id, visible.origin_project_name) == (
        original.id,
        "Mine",
        outfit.id,
        "Outfit",
    )
    assert [n.id for n in db_session.scalars(select(Note))] == [original.id]

    service.file_pattern(owner, outfit.id, pattern.id, size=None)

    assert _note_bodies(notes, owner, pattern) == ["Mine"]
    assert notes.get(owner, pattern.id, original.id).origin_project_name == "Outfit"


def _note_bodies(notes: NoteService, owner: User, pattern: Pattern) -> list[str]:
    page = notes.list(
        owner,
        pattern.id,
        page_number=None,
        q=None,
        sort=NoteSort.CREATED_AT,
        page=1,
        page_size=25,
    )
    return [n.body for n in page.items]


# --- Seen from one pattern ------------------------------------------------------------


def test_create_for_pattern_starts_a_project_holding_that_pattern(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    filed = service.create_for_pattern(owner, pattern.id, name="Linen dress", size="12")

    assert (filed.pattern_id, filed.size, filed.project.name, filed.material_notes) == (
        pattern.id,
        "12",
        "Linen dress",
        "",
    )
    assert _titles_in(service, owner, filed.project) == ["Chloe Dress"]


def test_a_pattern_can_start_several_projects_even_with_the_same_name(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    first = service.create_for_pattern(owner, pattern.id, name="Dress", size="12")
    second = service.create_for_pattern(owner, pattern.id, name="Dress", size="14")

    assert first.project_id != second.project_id
    assert _names_for(service, owner, pattern) == ["Dress", "Dress"]


def test_create_for_another_users_pattern_is_refused_as_not_found(
    service: ProjectService, db_session: Session, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError):
        service.create_for_pattern(other, pattern.id, name="Mine now", size=None)

    assert db_session.scalars(select(Project)).all() == []


def test_get_for_pattern_needs_the_pattern_filed_under_the_project(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    sweater = _pattern(db_session, owner, "Sarah Sweater")
    knit = service.create_for_pattern(owner, sweater.id, name="Knit", size=None)

    with pytest.raises(ProjectNotFoundError):
        service.get_for_pattern(owner, pattern.id, knit.project_id)

    assert service.get_for_pattern(owner, sweater.id, knit.project_id).project.name == "Knit"


# --- Deleting a folder (backlog item 11) ------------------------------------------


def test_delete_keeps_every_pattern_in_her_library(
    db_session: Session, service: ProjectService, owner: User, pattern: Pattern
) -> None:
    sewing = service.create(owner, name="Sewing")
    dresses = service.create(owner, name="Dresses", parent_id=sewing.id)
    elsewhere = service.create(owner, name="Elsewhere")
    skirt = _pattern(db_session, owner, "Skirt")
    service.file_pattern(owner, dresses.id, pattern.id, size=None)
    service.file_pattern(owner, sewing.id, skirt.id, size=None)
    service.file_pattern(owner, elsewhere.id, skirt.id, size=None)

    result = service.delete(owner, sewing.id)

    assert (result.folders, result.kept) == (1, ["Chloe Dress", "Skirt"])
    assert pattern.deleted_at is None
    assert skirt.deleted_at is None
    assert sewing.deleted_at is not None
    assert sewing.deleted_at == dresses.deleted_at
    assert elsewhere.deleted_at is None


def test_delete_leaves_out_a_pattern_already_in_recently_deleted(
    db_session: Session, service: ProjectService, owner: User, pattern: Pattern
) -> None:
    sewing = service.create(owner, name="Sewing")
    service.file_pattern(owner, sewing.id, pattern.id, size=None)
    earlier = utc_now()
    pattern.deleted_at = earlier
    db_session.commit()

    result = service.delete(owner, sewing.id)

    assert result.kept == []
    assert pattern.deleted_at == earlier


def test_remove_expired_clears_folders_after_30_days_but_not_their_patterns(
    db_session: Session, service: ProjectService, owner: User, pattern: Pattern
) -> None:
    old = service.create(owner, name="Old")
    recent = service.create(owner, name="Recent")
    service.create(owner, name="Live")
    service.file_pattern(owner, old.id, pattern.id, size=None)
    old.deleted_at = utc_now() - timedelta(days=31)
    recent.deleted_at = utc_now() - timedelta(days=29)
    db_session.commit()

    assert service.remove_expired() == 1

    names = db_session.scalars(select(Project.name).order_by(Project.name)).all()
    assert names == ["Live", "Recent"]
    assert db_session.scalars(select(ProjectPattern)).all() == []
    assert db_session.get(Pattern, pattern.id) is not None


def test_remove_expired_with_nothing_expired_removes_nothing(
    service: ProjectService, owner: User
) -> None:
    service.create(owner, name="Live")

    assert service.remove_expired() == 0


# --- Make available offline (Sprint 4 item 7) --------------------------------------


def test_make_available_offline_remembers_it_on_the_project(
    service: ProjectService, owner: User, db_session: Session
) -> None:
    project = service.create(owner, name="Winter coat")

    service.make_available_offline(owner, project.id)

    db_session.expire_all()
    assert db_session.get(Project, project.id).available_offline is True  # type: ignore[union-attr]


def test_make_available_offline_refuses_a_project_already_offline(
    service: ProjectService, owner: User
) -> None:
    project = service.create(owner, name="Winter coat")
    service.make_available_offline(owner, project.id)

    with pytest.raises(AlreadyAvailableOfflineError):
        service.make_available_offline(owner, project.id)


def test_remove_download_refuses_a_project_not_offline(
    service: ProjectService, owner: User
) -> None:
    project = service.create(owner, name="Winter coat")

    with pytest.raises(NotAvailableOfflineError):
        service.remove_download(owner, project.id)


def test_list_can_keep_only_projects_available_offline(
    service: ProjectService, owner: User
) -> None:
    chosen = service.create(owner, name="Winter coat")
    service.create(owner, name="Summer top")
    service.make_available_offline(owner, chosen.id)

    result = service.list(
        owner,
        q=None,
        sort=ProjectSort.CREATED_AT,
        page=1,
        page_size=25,
        available_offline=True,
    )

    assert [p.name for p in result.items] == ["Winter coat"]
