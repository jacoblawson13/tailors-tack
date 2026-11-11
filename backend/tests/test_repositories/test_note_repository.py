from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.note import Note, NoteSort
from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern
from app.models.user import User
from app.repositories.note_repository import NoteRepository
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.user_repository import UserRepository
from app.services.project_service import ProjectService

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
    body: str,
    *,
    page_number: int = 1,
    created_at: datetime = T0,
    is_deleted: bool = False,
) -> Note:
    return NoteRepository(db).add(
        Note(
            pattern_id=pattern.id,
            page_number=page_number,
            body=body,
            created_at=created_at,
            is_deleted=is_deleted,
        )
    )


def _bodies(db: Session, owner: User, pattern: Pattern, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "page_number": None,
        "q": None,
        "sort": NoteSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = NoteRepository(db).list_for_owner(owner.id, pattern.id, **defaults)  # type: ignore[arg-type]
    return [n.body for n in page.items]


# --- Ownership and scope -------------------------------------------------------


def test_list_returns_only_this_patterns_notes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")
    _add(db_session, pattern, "Dress note")
    _add(db_session, other_pattern, "Sweater note")

    assert _bodies(db_session, owner, pattern) == ["Dress note"]
    assert _bodies(db_session, owner, other_pattern) == ["Sweater note"]


def test_another_owner_sees_no_notes_even_with_the_right_pattern_id(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    note = _add(db_session, pattern, "Private")
    other = _user(db_session, "other")
    repo = NoteRepository(db_session)

    assert _bodies(db_session, other, pattern) == []
    assert repo.get_for_owner(other.id, pattern.id, note.id) is None
    assert repo.get_for_owner(owner.id, pattern.id, note.id) is note


def test_get_needs_the_notes_own_pattern(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    note = _add(db_session, pattern, "Dress note")
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")

    assert NoteRepository(db_session).get_for_owner(owner.id, other_pattern.id, note.id) is None


def test_deleted_notes_are_invisible(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Kept")
    gone = _add(db_session, pattern, "Gone", is_deleted=True)

    page = NoteRepository(db_session).list_for_owner(
        owner.id,
        pattern.id,
        page_number=None,
        q=None,
        sort=NoteSort.CREATED_AT,
        page=1,
        page_size=25,
    )
    assert [n.body for n in page.items] == ["Kept"]
    assert page.total == 1
    assert NoteRepository(db_session).get_for_owner(owner.id, pattern.id, gone.id) is None


# --- Filter by page --------------------------------------------------------------


def test_page_number_filter_returns_only_that_pages_notes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "On page 2", page_number=2)
    _add(db_session, pattern, "On page 3", page_number=3)
    _add(db_session, pattern, "Also page 2", page_number=2, created_at=T0 + timedelta(minutes=1))

    assert _bodies(db_session, owner, pattern, page_number=2) == ["On page 2", "Also page 2"]
    assert _bodies(db_session, owner, pattern, page_number=4) == []


# --- Search --------------------------------------------------------------------


def test_q_matches_note_text_ignoring_case(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "Ease the sleeve cap")
    _add(db_session, pattern, "Topstitch at 3 mm")

    assert _bodies(db_session, owner, pattern, q="SLEEVE") == ["Ease the sleeve cap"]
    assert _bodies(db_session, owner, pattern, q="nothing") == []


def test_q_treats_sql_wildcards_as_literal_text(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "Shorten by 10%")
    _add(db_session, pattern, "Shorten by 100 mm")

    assert _bodies(db_session, owner, pattern, q="10%") == ["Shorten by 10%"]


def test_q_and_page_number_combine(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Sleeve, page 1", page_number=1)
    _add(db_session, pattern, "Sleeve, page 2", page_number=2)
    _add(db_session, pattern, "Hem, page 2", page_number=2)

    assert _bodies(db_session, owner, pattern, q="sleeve", page_number=2) == ["Sleeve, page 2"]


# --- Sorting -------------------------------------------------------------------


def test_default_sort_is_oldest_first(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Second", created_at=T0 + timedelta(days=1))
    _add(db_session, pattern, "First", created_at=T0)
    _add(db_session, pattern, "Third", created_at=T0 + timedelta(days=2))

    assert _bodies(db_session, owner, pattern) == ["First", "Second", "Third"]
    assert _bodies(db_session, owner, pattern, sort=NoteSort.CREATED_AT_DESC) == [
        "Third",
        "Second",
        "First",
    ]


def test_sort_by_page_number_keeps_each_pages_notes_oldest_first(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "p3", page_number=3)
    _add(db_session, pattern, "p1 later", page_number=1, created_at=T0 + timedelta(minutes=1))
    _add(db_session, pattern, "p1", page_number=1)
    _add(db_session, pattern, "p2", page_number=2)

    assert _bodies(db_session, owner, pattern, sort=NoteSort.PAGE) == [
        "p1",
        "p1 later",
        "p2",
        "p3",
    ]
    assert _bodies(db_session, owner, pattern, sort=NoteSort.PAGE_DESC) == [
        "p3",
        "p2",
        "p1",
        "p1 later",
    ]


# --- Pagination ----------------------------------------------------------------


@pytest.fixture
def five_notes(db_session: Session, pattern: Pattern) -> None:
    for i in range(5):
        _add(db_session, pattern, f"Note {i}", created_at=T0 + timedelta(minutes=i))


@pytest.mark.usefixtures("five_notes")
@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["Note 0", "Note 1"]),  # first page
        (3, 2, ["Note 4"]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, ["Note 1"]),  # page_size 1
        (1, 100, ["Note 0", "Note 1", "Note 2", "Note 3", "Note 4"]),  # maximum page_size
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
    result = NoteRepository(db_session).list_for_owner(
        owner.id,
        pattern.id,
        page_number=None,
        q=None,
        sort=NoteSort.CREATED_AT,
        page=page,
        page_size=page_size,
    )

    assert [n.body for n in result.items] == expected
    assert result.total == 5


# --- Filter by project (backlog item 7) ---------------------------------------------


def _project_with(db: Session, owner: User, pattern: Pattern, name: str) -> Project:
    """A project of hers with this one pattern filed under it."""
    repo = ProjectRepository(db)
    project = repo.add(Project(owner_id=owner.id, name=name))
    repo.file(ProjectPattern(project_id=project.id, pattern_id=pattern.id))
    return project


def test_project_filter_returns_only_that_projects_notes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    project_one = _project_with(db_session, owner, pattern, "One")
    project_two = _project_with(db_session, owner, pattern, "Two")
    repo = NoteRepository(db_session)
    repo.add(Note(pattern_id=pattern.id, page_number=1, body="Pattern note"))
    repo.add(Note(pattern_id=pattern.id, project_id=project_one.id, page_number=1, body="One"))
    repo.add(Note(pattern_id=pattern.id, project_id=project_two.id, page_number=1, body="Two"))

    assert _bodies(db_session, owner, pattern, project_id=project_one.id) == ["One"]
    assert _bodies(db_session, owner, pattern, project_id=project_two.id) == ["Two"]
    # Without the filter, every note of the pattern, whichever it belongs to.
    assert _bodies(db_session, owner, pattern) == ["Pattern note", "One", "Two"]


def test_a_project_note_stays_owned_by_its_pdf_after_unfiling(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    project = _project_with(db_session, owner, pattern, "One")
    repo = NoteRepository(db_session)
    repo.add(Note(pattern_id=pattern.id, page_number=1, body="Pattern note"))
    note = repo.add(
        Note(
            pattern_id=pattern.id,
            project_id=project.id,
            origin_project_name=project.name,
            page_number=1,
            body="Project note",
        )
    )
    projects = ProjectRepository(db_session)

    filed = projects.get_filed(owner.id, project.id, pattern.id)
    assert filed is not None
    projects.unfile(filed)

    assert _bodies(db_session, owner, pattern) == ["Pattern note", "Project note"]
    visible_note = repo.get_for_owner(owner.id, pattern.id, note.id)
    assert visible_note is not None
    assert (visible_note.id, visible_note.project_id, visible_note.origin_project_name) == (
        note.id,
        project.id,
        "One",
    )

    restored = ProjectService(db_session).file_pattern(owner, project.id, pattern.id, size=None)
    assert restored is filed
    assert restored.active is True

    assert _bodies(db_session, owner, pattern) == ["Pattern note", "Project note"]
    assert repo.get_for_owner(owner.id, pattern.id, note.id) is not None
