from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.clip import Clip
from app.models.pattern import Pattern
from app.models.user import User
from app.models.whiteboard import Whiteboard, WhiteboardItem, WhiteboardSort
from app.repositories.clip_repository import ClipRepository
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.repositories.whiteboard_repository import WhiteboardRepository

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


def _clip(db: Session, pattern: Pattern, **changes: object) -> Clip:
    fields: dict[str, object] = {
        "pattern_id": pattern.id,
        "page_number": 1,
        "x": 0.1,
        "y": 0.1,
        "width": 0.5,
        "height": 0.25,
        **changes,
    }
    return ClipRepository(db).add(Clip(**fields))


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def pattern(db_session: Session, owner: User) -> Pattern:
    return _pattern(db_session, owner, "Chloe Dress")


@pytest.fixture
def repo(db_session: Session) -> WhiteboardRepository:
    return WhiteboardRepository(db_session)


def _boards(repo: WhiteboardRepository, pattern: Pattern, names: list[str]) -> None:
    for i, name in enumerate(names):
        repo.add(Whiteboard(pattern_id=pattern.id, name=name, created_at=T0 + timedelta(days=i)))


def _list(
    repo: WhiteboardRepository,
    owner: User,
    pattern: Pattern,
    *,
    q: str | None = None,
    sort: WhiteboardSort = WhiteboardSort.CREATED_AT,
    page: int = 1,
    page_size: int = 25,
) -> tuple[list[str], int]:
    result = repo.list_for_owner(
        owner.id, pattern.id, q=q, sort=sort, page=page, page_size=page_size
    )
    return [b.name for b in result.items], result.total


# --- Reading boards ----------------------------------------------------------------


def test_get_for_owner_finds_her_board(
    repo: WhiteboardRepository, owner: User, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))

    assert repo.get_for_owner(owner.id, pattern.id, board.id) == board


def test_get_for_owner_never_returns_another_users_board(
    repo: WhiteboardRepository, db_session: Session, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    other = _user(db_session, "other")

    assert repo.get_for_owner(other.id, pattern.id, board.id) is None


def test_get_for_owner_needs_the_boards_own_pattern(
    repo: WhiteboardRepository, db_session: Session, owner: User, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    second = _pattern(db_session, owner, "Jacket")

    assert repo.get_for_owner(owner.id, second.id, board.id) is None


def test_list_only_includes_this_patterns_boards(
    repo: WhiteboardRepository, db_session: Session, owner: User, pattern: Pattern
) -> None:
    _boards(repo, pattern, ["Clips"])
    _boards(repo, _pattern(db_session, owner, "Jacket"), ["Jacket clips"])

    assert _list(repo, owner, pattern) == (["Clips"], 1)


def test_list_searches_names_and_sorts(
    repo: WhiteboardRepository, owner: User, pattern: Pattern
) -> None:
    _boards(repo, pattern, ["Cutting", "assembly", "Cutting layout"])

    assert _list(repo, owner, pattern, q="cut", sort=WhiteboardSort.NAME_DESC) == (
        ["Cutting layout", "Cutting"],
        2,
    )
    assert _list(repo, owner, pattern, sort=WhiteboardSort.NAME)[0] == [
        "assembly",
        "Cutting",
        "Cutting layout",
    ]
    assert _list(repo, owner, pattern, sort=WhiteboardSort.CREATED_AT_DESC)[0] == [
        "Cutting layout",
        "assembly",
        "Cutting",
    ]


@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["B1", "B2"]),
        (2, 2, ["B3"]),
        (3, 2, []),
        (1, 1, ["B1"]),
        (1, 100, ["B1", "B2", "B3"]),
    ],
)
def test_list_pagination_boundaries(
    repo: WhiteboardRepository,
    owner: User,
    pattern: Pattern,
    page: int,
    page_size: int,
    expected: list[str],
) -> None:
    _boards(repo, pattern, ["B1", "B2", "B3"])

    assert _list(repo, owner, pattern, page=page, page_size=page_size) == (expected, 3)


# --- Items -------------------------------------------------------------------------


def test_items_come_least_recently_moved_first(
    repo: WhiteboardRepository, db_session: Session, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    first, second = _clip(db_session, pattern), _clip(db_session, pattern)
    repo.add_item(
        WhiteboardItem(
            whiteboard_id=board.id, clip_id=first.id, x=0, y=0, moved_at=T0 + timedelta(hours=1)
        )
    )
    repo.add_item(WhiteboardItem(whiteboard_id=board.id, clip_id=second.id, x=0, y=0, moved_at=T0))

    assert [i.clip_id for i in repo.items(board.id)] == [second.id, first.id]


def test_items_and_get_item_skip_deleted_clips(
    repo: WhiteboardRepository, db_session: Session, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    deleted = _clip(db_session, pattern, is_deleted=True)
    repo.add_item(WhiteboardItem(whiteboard_id=board.id, clip_id=deleted.id, x=5, y=5))

    assert repo.items(board.id) == []
    assert repo.get_item(board.id, deleted.id) is None


def test_remove_item_deletes_only_that_placement(
    repo: WhiteboardRepository, db_session: Session, pattern: Pattern
) -> None:
    board = repo.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    kept, removed = _clip(db_session, pattern), _clip(db_session, pattern)
    repo.add_item(WhiteboardItem(whiteboard_id=board.id, clip_id=kept.id, x=0, y=0))
    item = repo.add_item(WhiteboardItem(whiteboard_id=board.id, clip_id=removed.id, x=5, y=5))

    repo.remove_item(item)

    assert [i.clip_id for i in repo.items(board.id)] == [kept.id]
