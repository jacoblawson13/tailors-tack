from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.clip import Clip, ClipSort
from app.models.pattern import Pattern
from app.models.user import User
from app.repositories.clip_repository import ClipRepository
from app.repositories.pattern_repository import PatternRepository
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
    title: str | None,
    *,
    page_number: int = 1,
    created_at: datetime = T0,
    is_deleted: bool = False,
) -> Clip:
    return ClipRepository(db).add(
        Clip(
            pattern_id=pattern.id,
            page_number=page_number,
            x=0.1,
            y=0.1,
            width=0.5,
            height=0.2,
            title=title,
            created_at=created_at,
            is_deleted=is_deleted,
        )
    )


def _titles(db: Session, owner: User, pattern: Pattern, **kwargs: object) -> list[str | None]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": ClipSort.CREATED_AT,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = ClipRepository(db).list_for_owner(owner.id, pattern.id, **defaults)  # type: ignore[arg-type]
    return [c.title for c in page.items]


# --- Ownership and scope -------------------------------------------------------


def test_list_returns_only_this_patterns_clips(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")
    _add(db_session, pattern, "Yardage")
    _add(db_session, other_pattern, "Sweater sizes")

    assert _titles(db_session, owner, pattern) == ["Yardage"]
    assert _titles(db_session, owner, other_pattern) == ["Sweater sizes"]


def test_another_owner_sees_no_clips_even_with_the_right_pattern_id(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    clip = _add(db_session, pattern, "Yardage")
    other = _user(db_session, "other")
    repo = ClipRepository(db_session)

    assert _titles(db_session, other, pattern) == []
    assert repo.get_for_owner(other.id, pattern.id, clip.id) is None
    assert repo.get_for_owner(owner.id, pattern.id, clip.id) is clip


def test_get_needs_the_clips_own_pattern(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    clip = _add(db_session, pattern, "Yardage")
    other_pattern = _pattern(db_session, owner, "Sarah Sweater")

    assert ClipRepository(db_session).get_for_owner(owner.id, other_pattern.id, clip.id) is None


def test_deleted_clips_are_invisible(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Kept")
    gone = _add(db_session, pattern, "Gone", is_deleted=True)

    assert _titles(db_session, owner, pattern) == ["Kept"]
    page = ClipRepository(db_session).list_for_owner(
        owner.id, pattern.id, q=None, sort=ClipSort.CREATED_AT, page=1, page_size=25
    )
    assert page.total == 1
    assert ClipRepository(db_session).get_for_owner(owner.id, pattern.id, gone.id) is None


# --- Search --------------------------------------------------------------------


def test_q_matches_title_ignoring_case_and_skips_untitled(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "Yardage")
    _add(db_session, pattern, "Cutting layout")
    _add(db_session, pattern, None)

    assert _titles(db_session, owner, pattern, q="YARD") == ["Yardage"]
    assert _titles(db_session, owner, pattern, q="nothing") == []


def test_q_treats_sql_wildcards_as_literal_text(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "50% seam allowance")
    _add(db_session, pattern, "500 seam allowance")

    assert _titles(db_session, owner, pattern, q="50%") == ["50% seam allowance"]


# --- Sorting -------------------------------------------------------------------


def test_default_sort_is_oldest_first(db_session: Session, owner: User, pattern: Pattern) -> None:
    _add(db_session, pattern, "Second", created_at=T0 + timedelta(days=1))
    _add(db_session, pattern, "First", created_at=T0)
    _add(db_session, pattern, "Third", created_at=T0 + timedelta(days=2))

    assert _titles(db_session, owner, pattern) == ["First", "Second", "Third"]
    assert _titles(db_session, owner, pattern, sort=ClipSort.CREATED_AT_DESC) == [
        "Third",
        "Second",
        "First",
    ]


def test_sort_by_title_ignores_case_and_puts_untitled_last(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    for title in ["banana", None, "Apple"]:
        _add(db_session, pattern, title)

    assert _titles(db_session, owner, pattern, sort=ClipSort.TITLE) == ["Apple", "banana", None]
    assert _titles(db_session, owner, pattern, sort=ClipSort.TITLE_DESC) == [
        "banana",
        "Apple",
        None,
    ]


def test_sort_by_page_number_both_directions(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern, "p3", page_number=3)
    _add(db_session, pattern, "p1", page_number=1)
    _add(db_session, pattern, "p2", page_number=2)

    assert _titles(db_session, owner, pattern, sort=ClipSort.PAGE) == ["p1", "p2", "p3"]
    assert _titles(db_session, owner, pattern, sort=ClipSort.PAGE_DESC) == ["p3", "p2", "p1"]


# --- Pagination ----------------------------------------------------------------


@pytest.fixture
def five_clips(db_session: Session, pattern: Pattern) -> None:
    for i in range(5):
        _add(db_session, pattern, f"Clip {i}", created_at=T0 + timedelta(minutes=i))


@pytest.mark.usefixtures("five_clips")
@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["Clip 0", "Clip 1"]),  # first page
        (3, 2, ["Clip 4"]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, ["Clip 1"]),  # page_size 1
        (1, 100, ["Clip 0", "Clip 1", "Clip 2", "Clip 3", "Clip 4"]),  # maximum page_size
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
    result = ClipRepository(db_session).list_for_owner(
        owner.id, pattern.id, q=None, sort=ClipSort.CREATED_AT, page=page, page_size=page_size
    )

    assert [c.title for c in result.items] == expected
    assert result.total == 5
