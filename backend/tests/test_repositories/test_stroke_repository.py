from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.stroke import Stroke, StrokeSort
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.stroke_repository import StrokeRepository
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
    color: str = "#000000",
    *,
    page_number: int = 1,
    created_at: datetime = T0,
    is_deleted: bool = False,
) -> Stroke:
    return StrokeRepository(db).add(
        Stroke(
            pattern_id=pattern.id,
            page_number=page_number,
            points=[[0.1, 0.2], [0.3, 0.4]],
            color=color,
            width=0.004,
            created_at=created_at,
            is_deleted=is_deleted,
        )
    )


def _list(
    db: Session,
    owner: User,
    pattern: Pattern,
    *,
    page_number: int | None = None,
    sort: StrokeSort = StrokeSort.CREATED_AT,
    page: int = 1,
    page_size: int = 25,
) -> list[int]:
    result = StrokeRepository(db).list_for_owner(
        owner.id, pattern.id, page_number=page_number, sort=sort, page=page, page_size=page_size
    )
    return [s.id for s in result.items]


def test_points_come_back_as_saved(db_session: Session, owner: User, pattern: Pattern) -> None:
    stroke = _add(db_session, pattern)
    db_session.expire_all()

    found = StrokeRepository(db_session).get_for_owner(owner.id, pattern.id, stroke.id)

    assert found is not None
    assert found.points == [[0.1, 0.2], [0.3, 0.4]]


def test_list_returns_only_this_patterns_strokes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    mine = _add(db_session, pattern)
    _add(db_session, _pattern(db_session, owner, "Other Pattern"))

    assert _list(db_session, owner, pattern) == [mine.id]


def test_another_owner_sees_no_strokes_even_with_the_right_pattern_id(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    stroke = _add(db_session, pattern)
    other = _user(db_session, "other")
    repository = StrokeRepository(db_session)

    assert _list(db_session, other, pattern) == []
    assert repository.get_for_owner(other.id, pattern.id, stroke.id) is None
    assert repository.get_for_owner(other.id, pattern.id, stroke.id, include_erased=True) is None


def test_get_needs_the_strokes_own_pattern(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    stroke = _add(db_session, pattern)
    elsewhere = _pattern(db_session, owner, "Other Pattern")

    assert StrokeRepository(db_session).get_for_owner(owner.id, elsewhere.id, stroke.id) is None


def test_erased_strokes_are_invisible_unless_asked_for(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    erased = _add(db_session, pattern, is_deleted=True)
    repository = StrokeRepository(db_session)

    assert _list(db_session, owner, pattern) == []
    assert repository.get_for_owner(owner.id, pattern.id, erased.id) is None
    assert repository.get_for_owner(owner.id, pattern.id, erased.id, include_erased=True) is erased


def test_page_number_filter_returns_only_that_pages_strokes(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    on_two = _add(db_session, pattern, page_number=2)
    _add(db_session, pattern, page_number=3)

    assert _list(db_session, owner, pattern, page_number=2) == [on_two.id]


def test_default_sort_is_drawing_order_and_can_be_reversed(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    second = _add(db_session, pattern, created_at=T0 + timedelta(seconds=1))
    first = _add(db_session, pattern, created_at=T0)
    # Same instant as `first`: the id decides, so pages never shuffle.
    tie = _add(db_session, pattern, created_at=T0)

    assert _list(db_session, owner, pattern) == [first.id, tie.id, second.id]
    assert _list(db_session, owner, pattern, sort=StrokeSort.CREATED_AT_DESC) == [
        second.id,
        tie.id,
        first.id,
    ]


@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, [0, 1]),  # first page
        (3, 2, [4]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, [1]),  # page_size 1
        (1, 100, [0, 1, 2, 3, 4]),  # maximum page_size
    ],
)
def test_pagination_boundaries(
    db_session: Session,
    owner: User,
    pattern: Pattern,
    page: int,
    page_size: int,
    expected: list[int],
) -> None:
    strokes = [_add(db_session, pattern, created_at=T0 + timedelta(seconds=i)) for i in range(5)]

    result = StrokeRepository(db_session).list_for_owner(
        owner.id,
        pattern.id,
        page_number=None,
        sort=StrokeSort.CREATED_AT,
        page=page,
        page_size=page_size,
    )

    assert [s.id for s in result.items] == [strokes[i].id for i in expected]
    assert result.total == 5


def test_list_on_page_returns_every_showing_line_on_that_page_in_drawing_order(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    later = _add(db_session, pattern, "#000002", created_at=T0 + timedelta(minutes=1))
    earlier = _add(db_session, pattern, "#000001")
    _add(db_session, pattern, "#000003", is_deleted=True)
    _add(db_session, pattern, "#000004", page_number=2)
    _add(db_session, _pattern(db_session, owner, "Other"), "#000005")
    for i in range(30):  # More than one page of the paged list.
        _add(db_session, pattern, "#00000f", created_at=T0 + timedelta(hours=1, seconds=i))

    lines = StrokeRepository(db_session).list_on_page(owner.id, pattern.id, 1)

    assert lines[:2] == [earlier, later]
    assert len(lines) == 32


def test_list_on_page_shows_nothing_to_another_owner(
    db_session: Session, owner: User, pattern: Pattern
) -> None:
    _add(db_session, pattern)
    stranger = _user(db_session, "stranger")

    assert StrokeRepository(db_session).list_on_page(stranger.id, pattern.id, 1) == []
