import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import PatternNotFoundError, ProjectNotFoundError
from app.models.pattern import Pattern
from app.models.project import Project, ProjectSort
from app.models.types import utc_now
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.project_service import ProjectService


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
def service(db_session: Session) -> ProjectService:
    return ProjectService(db_session)


def _names(service: ProjectService, owner: User, pattern: Pattern) -> list[str]:
    page = service.list(
        owner, pattern.id, q=None, sort=ProjectSort.CREATED_AT, page=1, page_size=25
    )
    return [p.name for p in page.items]


# --- Create ----------------------------------------------------------------------


def test_create_saves_name_size_and_fabric_under_the_pattern(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    project = service.create(
        owner, pattern.id, name="Linen dress", size="12", fabric="Washed linen, olive"
    )

    assert project.id is not None
    assert (project.pattern_id, project.name, project.size, project.fabric) == (
        pattern.id,
        "Linen dress",
        "12",
        "Washed linen, olive",
    )
    assert project.created_at.tzinfo is not None


def test_a_pattern_can_have_several_projects_even_with_the_same_name(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    first = service.create(owner, pattern.id, name="Summer dress", size="12", fabric="Linen")
    second = service.create(owner, pattern.id, name="Summer dress", size="14", fabric="Cotton")

    assert first.id != second.id
    assert _names(service, owner, pattern) == ["Summer dress", "Summer dress"]


def test_create_on_another_users_pattern_is_refused_as_not_found(
    service: ProjectService, db_session: Session, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError) as caught:
        service.create(other, pattern.id, name="Mine now", size=None, fabric=None)

    assert caught.value.code == "pattern_not_found"
    assert db_session.scalars(select(Project)).all() == []


def test_create_on_a_pattern_in_recently_deleted_is_refused_as_not_found(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    pattern.deleted_at = utc_now()
    db_session.commit()

    with pytest.raises(PatternNotFoundError):
        service.create(owner, pattern.id, name="Too late", size=None, fabric=None)


# --- Read ------------------------------------------------------------------------


def test_list_on_another_users_pattern_is_refused_as_not_found(
    service: ProjectService, owner: User, other: User, pattern: Pattern
) -> None:
    service.create(owner, pattern.id, name="Private", size=None, fabric=None)

    with pytest.raises(PatternNotFoundError):
        _names(service, other, pattern)


def test_projects_are_hidden_while_their_pattern_is_deleted_and_back_after_restore(
    service: ProjectService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    service.create(owner, pattern.id, name="Keep me", size=None, fabric=None)

    pattern.deleted_at = utc_now()
    db_session.commit()
    with pytest.raises(PatternNotFoundError):
        _names(service, owner, pattern)

    pattern.deleted_at = None
    db_session.commit()
    assert _names(service, owner, pattern) == ["Keep me"]


def test_get_returns_the_saved_details(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    created = service.create(owner, pattern.id, name="Linen dress", size="12", fabric="Linen")

    found = service.get(owner, pattern.id, created.id)

    assert (found.name, found.size, found.fabric) == ("Linen dress", "12", "Linen")


def test_get_a_missing_project_says_project_not_found(
    service: ProjectService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(ProjectNotFoundError) as caught:
        service.get(owner, pattern.id, 999)

    assert caught.value.code == "project_not_found"


def test_get_another_users_project_is_refused_as_not_found(
    service: ProjectService, owner: User, other: User, pattern: Pattern
) -> None:
    created = service.create(owner, pattern.id, name="Private", size=None, fabric=None)

    with pytest.raises(PatternNotFoundError):
        service.get(other, pattern.id, created.id)
