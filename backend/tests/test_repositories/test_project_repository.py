from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern, ProjectPatternSort, ProjectSort
from app.models.types import utc_now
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
    owner: User,
    name: str,
    *,
    fabric: str | None = None,
    created_at: datetime = T0,
) -> Project:
    return ProjectRepository(db).add(
        Project(owner_id=owner.id, name=name, legacy_fabric_pending=fabric, created_at=created_at)
    )


def _file(
    db: Session,
    project: Project,
    pattern: Pattern,
    *,
    size: str | None = None,
    created_at: datetime = T0,
) -> ProjectPattern:
    return ProjectRepository(db).file(
        ProjectPattern(
            project_id=project.id, pattern_id=pattern.id, size=size, created_at=created_at
        )
    )


def _project_names(db: Session, owner: User, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": ProjectSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = ProjectRepository(db).list_for_owner(owner.id, **defaults)  # type: ignore[arg-type]
    return [p.name for p in page.items]


def _names_for_pattern(db: Session, owner: User, pattern: Pattern, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": ProjectSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = ProjectRepository(db).list_projects_for_pattern(owner.id, pattern.id, **defaults)  # type: ignore[arg-type]
    return [f.project.name for f in page.items]


def _titles_in(db: Session, owner: User, project: Project, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": ProjectPatternSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = ProjectRepository(db).list_patterns_in_project(owner.id, project.id, **defaults)  # type: ignore[arg-type]
    return [f.pattern.title for f in page.items]


# --- Her projects -----------------------------------------------------------------


def test_list_returns_only_her_projects(db_session: Session, owner: User) -> None:
    other = _user(db_session, "other")
    _add(db_session, owner, "Linen dress")
    _add(db_session, other, "Their coat")
    repo = ProjectRepository(db_session)
    theirs = repo.list_for_owner(
        other.id, q=None, sort=ProjectSort.CREATED_AT, page=1, page_size=25
    ).items[0]

    assert _project_names(db_session, owner) == ["Linen dress"]
    assert repo.get_for_owner(owner.id, theirs.id) is None
    assert repo.get_for_owner(other.id, theirs.id) is theirs


def test_a_project_with_no_patterns_is_still_listed(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Not started")

    assert _project_names(db_session, owner) == ["Not started"]


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("LINEN", ["Linen dress"]),  # name, ignoring case
        ("silk", []),  # legacy fabric is no longer searchable
        ("nothing like it", []),
    ],
)
def test_q_matches_project_name_only(
    db_session: Session, owner: User, q: str, expected: list[str]
) -> None:
    _add(db_session, owner, "Linen dress", fabric="Washed linen")
    _add(db_session, owner, "Wedding guest", fabric="Silk crepe")

    assert _project_names(db_session, owner, q=q) == expected


def test_q_treats_sql_wildcards_as_literal_text(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Dress 50% wool")
    _add(db_session, owner, "Top 500 wool")

    assert _project_names(db_session, owner, q="50%") == ["Dress 50% wool"]
    assert _project_names(db_session, owner, q="_") == []


def test_default_sort_is_oldest_first(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Second", created_at=T0 + timedelta(days=1))
    _add(db_session, owner, "First", created_at=T0)

    assert _project_names(db_session, owner) == ["First", "Second"]
    assert _project_names(db_session, owner, sort=ProjectSort.CREATED_AT_DESC) == [
        "Second",
        "First",
    ]


def test_sort_by_name_ignores_case(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "beta")
    _add(db_session, owner, "Alpha")
    _add(db_session, owner, "Gamma")

    assert _project_names(db_session, owner, sort=ProjectSort.NAME) == ["Alpha", "beta", "Gamma"]
    assert _project_names(db_session, owner, sort=ProjectSort.NAME_DESC) == [
        "Gamma",
        "beta",
        "Alpha",
    ]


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
def test_project_pagination_boundaries(
    db_session: Session, owner: User, page: int, page_size: int, expected: list[str]
) -> None:
    for i in range(5):
        _add(db_session, owner, f"Make {i}", created_at=T0 + timedelta(minutes=i))

    result = ProjectRepository(db_session).list_for_owner(
        owner.id, q=None, sort=ProjectSort.CREATED_AT, page=page, page_size=page_size
    )

    assert [p.name for p in result.items] == expected
    assert result.total == 5


# --- The patterns in a project -------------------------------------------------------


def test_a_project_lists_only_its_own_patterns_with_their_sizes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    skirt = _pattern(db_session, owner, "Gathered Skirt")
    _pattern(db_session, owner, "Not filed")
    outfit = _add(db_session, owner, "Summer outfit")
    _file(db_session, outfit, pattern, size="12")
    _file(db_session, outfit, skirt, size="14", created_at=T0 + timedelta(minutes=1))

    page = ProjectRepository(db_session).list_patterns_in_project(
        owner.id, outfit.id, q=None, sort=ProjectPatternSort.CREATED_AT, page=1, page_size=25
    )

    assert [(f.pattern.title, f.size) for f in page.items] == [
        ("Chloe Dress", "12"),
        ("Gathered Skirt", "14"),
    ]
    assert page.total == 2


def test_one_pattern_can_be_filed_under_several_projects_at_different_sizes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    linen = _add(db_session, owner, "Linen")
    wool = _add(db_session, owner, "Wool", created_at=T0 + timedelta(days=1))
    _file(db_session, linen, pattern, size="12")
    _file(db_session, wool, pattern, size="14")

    page = ProjectRepository(db_session).list_projects_for_pattern(
        owner.id, pattern.id, q=None, sort=ProjectSort.CREATED_AT, page=1, page_size=25
    )

    assert [(f.project.name, f.size) for f in page.items] == [("Linen", "12"), ("Wool", "14")]


def test_a_pattern_in_recently_deleted_is_left_out_of_its_projects(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = _add(db_session, owner, "Outfit")
    _file(db_session, outfit, pattern)
    pattern.deleted_at = utc_now()
    db_session.flush()
    repo = ProjectRepository(db_session)

    assert _titles_in(db_session, owner, outfit) == []
    assert repo.get_filed(owner.id, outfit.id, pattern.id) is None
    # The link is kept, so restoring the pattern puts it back in the project.
    assert repo.is_filed(outfit.id, pattern.id)


def test_another_owner_cannot_see_a_filed_pattern(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    outfit = _add(db_session, owner, "Private")
    _file(db_session, outfit, pattern)
    other = _user(db_session, "other")
    repo = ProjectRepository(db_session)

    assert _titles_in(db_session, other, outfit) == []
    assert _names_for_pattern(db_session, other, pattern) == []
    assert repo.get_filed(other.id, outfit.id, pattern.id) is None
    assert repo.get_filed(owner.id, outfit.id, pattern.id) is not None


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("chloe", ["Chloe Dress"]),  # title, ignoring case
        ("size 14", ["Gathered Skirt"]),  # size
        ("nothing like it", []),
    ],
)
def test_q_matches_filed_pattern_title_and_size(
    db_session: Session, owner: User, pattern: Pattern, q: str, expected: list[str]
) -> None:
    skirt = _pattern(db_session, owner, "Gathered Skirt")
    outfit = _add(db_session, owner, "Outfit")
    _file(db_session, outfit, pattern, size="12")
    _file(db_session, outfit, skirt, size="Size 14")

    assert _titles_in(db_session, owner, outfit, q=q) == expected


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("LINEN", ["Linen dress"]),  # project name
        ("size 14", ["Wedding guest"]),  # this pattern's size in the project
        ("silk", []),  # project-wide fabric no longer exists
        ("nothing like it", []),
    ],
)
def test_q_for_a_pattern_matches_project_name_and_size(
    db_session: Session, owner: User, pattern: Pattern, q: str, expected: list[str]
) -> None:
    _file(db_session, _add(db_session, owner, "Linen dress", fabric="Washed linen"), pattern)
    _file(
        db_session,
        _add(db_session, owner, "Wedding guest", fabric="Silk crepe"),
        pattern,
        size="Size 14",
    )

    assert _names_for_pattern(db_session, owner, pattern, q=q) == expected


def test_filed_patterns_sort_by_title_ignoring_case(db_session: Session, owner: User) -> None:
    outfit = _add(db_session, owner, "Outfit")
    for title in ["beta", "Alpha", "Gamma"]:
        _file(db_session, outfit, _pattern(db_session, owner, title))

    assert _titles_in(db_session, owner, outfit, sort=ProjectPatternSort.TITLE) == [
        "Alpha",
        "beta",
        "Gamma",
    ]
    assert _titles_in(db_session, owner, outfit, sort=ProjectPatternSort.TITLE_DESC) == [
        "Gamma",
        "beta",
        "Alpha",
    ]
    assert _titles_in(db_session, owner, outfit, sort=ProjectPatternSort.CREATED_AT_DESC) == [
        "Gamma",
        "Alpha",
        "beta",
    ]


@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["Piece 0", "Piece 1"]),  # first page
        (3, 2, ["Piece 4"]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, ["Piece 1"]),  # page_size 1
        (1, 100, ["Piece 0", "Piece 1", "Piece 2", "Piece 3", "Piece 4"]),  # maximum
    ],
)
def test_filed_pattern_pagination_boundaries(
    db_session: Session, owner: User, page: int, page_size: int, expected: list[str]
) -> None:
    outfit = _add(db_session, owner, "Outfit")
    for i in range(5):
        piece = _pattern(db_session, owner, f"Piece {i}")
        _file(db_session, outfit, piece, created_at=T0 + timedelta(minutes=i))

    result = ProjectRepository(db_session).list_patterns_in_project(
        owner.id,
        outfit.id,
        q=None,
        sort=ProjectPatternSort.CREATED_AT,
        page=page,
        page_size=page_size,
    )

    assert [f.pattern.title for f in result.items] == expected
    assert result.total == 5


# --- Folders inside folders ---------------------------------------------------------


def _inside(db: Session, owner: User, name: str, parent: Project) -> Project:
    return ProjectRepository(db).add(Project(owner_id=owner.id, name=name, parent_id=parent.id))


def test_top_level_leaves_out_folders_inside_others(db_session: Session, owner: User) -> None:
    sewing = _add(db_session, owner, "Sewing")
    _inside(db_session, owner, "Dresses", sewing)

    assert _project_names(db_session, owner, top_level=True) == ["Sewing"]
    assert _project_names(db_session, owner) == ["Sewing", "Dresses"]


def test_parent_id_keeps_only_folders_directly_inside(db_session: Session, owner: User) -> None:
    sewing = _add(db_session, owner, "Sewing")
    dresses = _inside(db_session, owner, "Dresses", sewing)
    _inside(db_session, owner, "Linen dress", dresses)

    assert _project_names(db_session, owner, parent_id=sewing.id) == ["Dresses"]


def test_counts_cover_every_project_asked_for_even_empty_ones(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    sewing = _add(db_session, owner, "Sewing")
    dresses = _inside(db_session, owner, "Dresses", sewing)
    _file(db_session, sewing, pattern)
    _file(db_session, sewing, _pattern(db_session, owner, "Skirt"))

    counts = ProjectRepository(db_session).counts(owner.id, [sewing.id, dresses.id])

    assert (counts[sewing.id].patterns, counts[sewing.id].folders) == (2, 1)
    assert (counts[dresses.id].patterns, counts[dresses.id].folders) == (0, 0)


def test_counts_leave_out_patterns_in_recently_deleted(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    sewing = _add(db_session, owner, "Sewing")
    _file(db_session, sewing, pattern)
    pattern.deleted_at = utc_now()
    db_session.flush()

    assert ProjectRepository(db_session).counts(owner.id, [sewing.id])[sewing.id].patterns == 0


def test_counts_of_no_projects_is_empty(db_session: Session, owner: User) -> None:
    assert ProjectRepository(db_session).counts(owner.id, []) == {}


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        (ProjectSort.DELETED_AT, ["First", "Second"]),
        (ProjectSort.DELETED_AT_DESC, ["Second", "First"]),
    ],
)
def test_recently_deleted_sorts_by_when_each_was_deleted(
    db_session: Session, owner: User, sort: ProjectSort, expected: list[str]
) -> None:
    _add(db_session, owner, "Second").deleted_at = T0 + timedelta(days=2)
    _add(db_session, owner, "First").deleted_at = T0 + timedelta(days=1)
    _add(db_session, owner, "Live")
    db_session.flush()

    page = ProjectRepository(db_session).list_for_owner(
        owner.id, q=None, sort=sort, page=1, page_size=25, deleted_after=T0
    )

    assert [p.name for p in page.items] == expected
