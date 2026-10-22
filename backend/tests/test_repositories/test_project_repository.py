from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.project import Project, ProjectSort
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.user_repository import UserRepository

T0 = datetime(2026, 1, 1, tzinfo=UTC)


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
def pattern(db_session: Session, owner: User) -> Pattern:
    return _pattern(db_session, owner, "Chloe Dress")


def _add(
    db: Session,
    pattern: Pattern,
    name: str,
    *,
    size: str | None = None,
    fabric: str | None = None,
    created_at: datetime = T0,
) -> Project:
    return ProjectRepository(db).add(
        Project(pattern_id=pattern.id, name=name, size=size, fabric=fabric, created_at=created_at)
    )


def _names(db: Session, owner: User, pattern: Pattern, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": ProjectSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = ProjectRepository(db).list_for_owner(owner.id, pattern.id, **defaults)  # type: ignore[arg-type]
    return [p.name for p in page.items]


# --- Ownership and scope -------------------------------------------------------


def test_list_returns_only_this_patterns_projects(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")
    _add(db_session, pattern, "Linen dress")
    _add(db_session, other_pattern, "Wool sweater")

    assert _names(db_session, owner, pattern) == ["Linen dress"]
    assert _names(db_session, owner, other_pattern) == ["Wool sweater"]


def test_another_owner_sees_no_projects_even_with_the_right_pattern_id(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    project = _add(db_session, pattern, "Private")
    other = _user(db_session, "other")
    repo = ProjectRepository(db_session)

    assert _names(db_session, other, pattern) == []
    assert repo.get_for_owner(other.id, pattern.id, project.id) is None
    assert repo.get_for_owner(owner.id, pattern.id, project.id) is project


def test_get_needs_the_projects_own_pattern(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    project = _add(db_session, pattern, "Linen dress")
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")

    assert (
        ProjectRepository(db_session).get_for_owner(owner.id, other_pattern.id, project.id) is None
    )


# --- Search ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("LINEN", ["Linen dress"]),  # name, ignoring case
        ("size 14", ["Wedding guest"]),  # size
        ("silk", ["Wedding guest"]),  # fabric
        ("dress", ["Linen dress"]),
        ("nothing like it", []),
    ],
)
def test_q_matches_name_size_and_fabric(
    db_session: Session, owner: User, pattern: Pattern, q: str, expected: list[str]
) -> None:
    _add(db_session, pattern, "Linen dress", size="12", fabric="Washed linen")
    _add(db_session, pattern, "Wedding guest", size="Size 14", fabric="Silk crepe")

    assert _names(db_session, owner, pattern, q=q) == expected


def test_q_treats_sql_wildcards_as_literal_text(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "Dress", fabric="50% wool")
    _add(db_session, pattern, "Top", fabric="500 wool")

    assert _names(db_session, owner, pattern, q="50%") == ["Dress"]
    assert _names(db_session, owner, pattern, q="_") == []


def test_q_skips_projects_without_a_size_or_fabric(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "Toile")

    assert _names(db_session, owner, pattern, q="cotton") == []
    assert _names(db_session, owner, pattern, q="toile") == ["Toile"]


# --- Sort ------------------------------------------------------------------------


def test_default_sort_is_oldest_first(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Second", created_at=T0 + timedelta(days=1))
    _add(db_session, pattern, "First", created_at=T0)

    assert _names(db_session, owner, pattern) == ["First", "Second"]
    assert _names(db_session, owner, pattern, sort=ProjectSort.CREATED_AT_DESC) == [
        "Second",
        "First",
    ]


def test_sort_by_name_ignores_case(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "beta")
    _add(db_session, pattern, "Alpha")
    _add(db_session, pattern, "Gamma")

    assert _names(db_session, owner, pattern, sort=ProjectSort.NAME) == ["Alpha", "beta", "Gamma"]
    assert _names(db_session, owner, pattern, sort=ProjectSort.NAME_DESC) == [
        "Gamma",
        "beta",
        "Alpha",
    ]


# --- Paging ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["Make 0", "Make 1"]),  # first page
        (3, 2, ["Make 4"]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, ["Make 1"]),  # page_size 1
        (1, 100, ["Make 0", "Make 1", "Make 2", "Make 3", "Make 4"]),  # maximum page_size
    ],
)
def test_pagination_boundaries(
    db_session: Session,
    owner: User,
    pattern: Pattern,
    page: int,
    page_size: int,
    expected: list[str],
) -> None:
    for i in range(5):
        _add(db_session, pattern, f"Make {i}", created_at=T0 + timedelta(minutes=i))

    result = ProjectRepository(db_session).list_for_owner(
        owner.id, pattern.id, q=None, sort=ProjectSort.CREATED_AT, page=page, page_size=page_size
    )

    assert [p.name for p in result.items] == expected
    assert result.total == 5
