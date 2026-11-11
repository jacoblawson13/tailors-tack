from io import BytesIO
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError, WhiteboardNotFoundError
from app.models.clip import Clip
from app.models.pattern import Pattern
from app.models.user import User
from app.models.whiteboard import Whiteboard, WhiteboardItem, WhiteboardSort
from app.repositories.file_store import LocalFileStore
from app.repositories.user_repository import UserRepository
from app.services.clip_service import ClipService
from app.services.pattern_service import IncomingFile, PatternService
from app.services.whiteboard_service import WhiteboardService
from tests.conftest import MINIMAL_PDF

BOX = {"page_number": 1, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.25}


def _user(db: Session, name: str) -> User:
    return UserRepository(db).add(
        User(username=name, email=f"{name}@example.com", password_hash="x")
    )


def _upload(db: Session, storage_dir: Path, owner: User, title: str) -> Pattern:
    service = PatternService(db, LocalFileStore(storage_dir), max_upload_bytes=1024 * 1024)
    return service.upload(
        owner, title=title, designer=None, files=[IncomingFile("p.pdf", BytesIO(MINIMAL_PDF))]
    )


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def other(db_session: Session) -> User:
    return _user(db_session, "other")


@pytest.fixture
def pattern(db_session: Session, storage_dir: Path, owner: User) -> Pattern:
    return _upload(db_session, storage_dir, owner, "Chloe Dress")


@pytest.fixture
def service(db_session: Session) -> WhiteboardService:
    return WhiteboardService(db_session)


@pytest.fixture
def board(service: WhiteboardService, owner: User, pattern: Pattern) -> Whiteboard:
    return service.list(
        owner, pattern.id, q=None, sort=WhiteboardSort.CREATED_AT, page=1, page_size=25
    ).items[0]


def _clip(db: Session, owner: User, pattern: Pattern) -> Clip:
    return ClipService(db).create(owner, pattern.id, **BOX, title=None)


# --- Every pattern has its Clips board ----------------------------------------------


def test_uploading_a_pattern_gives_it_one_board_called_clips(
    service: WhiteboardService, owner: User, pattern: Pattern
) -> None:
    result = service.list(
        owner, pattern.id, q=None, sort=WhiteboardSort.CREATED_AT, page=1, page_size=25
    )

    assert [(b.name, b.pattern_id) for b in result.items] == [("Clips", pattern.id)]
    assert result.total == 1


def test_listing_another_users_boards_is_refused_as_not_found(
    service: WhiteboardService, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError) as caught:
        service.list(other, pattern.id, q=None, sort=WhiteboardSort.NAME, page=1, page_size=25)

    assert caught.value.code == "pattern_not_found"


def test_getting_another_patterns_board_is_refused_as_not_found(
    service: WhiteboardService,
    db_session: Session,
    storage_dir: Path,
    owner: User,
    board: Whiteboard,
) -> None:
    jacket = _upload(db_session, storage_dir, owner, "Jacket")

    with pytest.raises(WhiteboardNotFoundError) as caught:
        service.get(owner, jacket.id, board.id)

    assert caught.value.code == "whiteboard_not_found"


# --- Moving a clip (AT-3.5, AT-3.6) ---------------------------------------------------


def test_placing_a_clip_saves_its_spot(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)

    placement = service.place(owner, pattern.id, board.id, clip.id, x=320, y=48)

    assert placement.created is True
    assert (placement.item.x, placement.item.y) == (320, 48)
    assert [(i.clip_id, i.x, i.y) for i in service.items(owner, pattern.id, board.id)] == [
        (clip.id, 320, 48)
    ]


def test_moving_a_placed_clip_updates_the_same_spot_and_puts_it_on_top(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    first, second = _clip(db_session, owner, pattern), _clip(db_session, owner, pattern)
    service.place(owner, pattern.id, board.id, first.id, x=0, y=0)
    service.place(owner, pattern.id, board.id, second.id, x=10, y=10)

    placement = service.place(owner, pattern.id, board.id, first.id, x=500, y=600)

    assert placement.created is False
    items = service.items(owner, pattern.id, board.id)
    assert [(i.clip_id, i.x, i.y) for i in items] == [(second.id, 10, 10), (first.id, 500, 600)]
    assert len(db_session.scalars(select(WhiteboardItem)).all()) == 2


def test_a_clip_keeps_the_width_she_gives_it_until_a_placement_without_one(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)

    resized = service.place(owner, pattern.id, board.id, clip.id, x=0, y=0, width=480)
    assert resized.item.width == 480
    moved = service.place(owner, pattern.id, board.id, clip.id, x=40, y=40, width=480)
    assert (moved.item.x, moved.item.width) == (40, 480)

    reset = service.place(owner, pattern.id, board.id, clip.id, x=40, y=40)

    assert reset.item.width is None
    assert service.get_item(owner, pattern.id, board.id, clip.id).width is None


def test_another_patterns_clip_cannot_go_on_this_board(
    service: WhiteboardService,
    db_session: Session,
    storage_dir: Path,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    jacket = _upload(db_session, storage_dir, owner, "Jacket")
    jacket_clip = _clip(db_session, owner, jacket)

    with pytest.raises(ClipNotFoundError) as caught:
        service.place(owner, pattern.id, board.id, jacket_clip.id, x=0, y=0)

    assert caught.value.code == "clip_not_found"
    assert db_session.scalars(select(WhiteboardItem)).all() == []


def test_a_deleted_clip_cannot_be_moved(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)
    ClipService(db_session).delete(owner, pattern.id, clip.id)

    with pytest.raises(ClipNotFoundError):
        service.place(owner, pattern.id, board.id, clip.id, x=0, y=0)


def test_another_user_cannot_move_her_clips(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    other: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)

    with pytest.raises(PatternNotFoundError):
        service.place(other, pattern.id, board.id, clip.id, x=0, y=0)

    assert db_session.scalars(select(WhiteboardItem)).all() == []


def test_deleting_a_clip_takes_it_off_the_board(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)
    service.place(owner, pattern.id, board.id, clip.id, x=1, y=2)

    ClipService(db_session).delete(owner, pattern.id, clip.id)

    assert service.items(owner, pattern.id, board.id) == []
    with pytest.raises(ClipNotFoundError):
        service.get_item(owner, pattern.id, board.id, clip.id)


# --- Taking a clip off the board ---------------------------------------------------


def test_removing_a_clip_takes_it_off_the_board_but_keeps_the_clip(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)
    service.place(owner, pattern.id, board.id, clip.id, x=1, y=2, width=300)

    service.remove(owner, pattern.id, board.id, clip.id)

    assert service.items(owner, pattern.id, board.id) == []
    assert db_session.scalars(select(WhiteboardItem)).all() == []
    assert ClipService(db_session).get(owner, pattern.id, clip.id).is_deleted is False


def test_placing_a_removed_clip_again_starts_at_printed_size(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)
    service.place(owner, pattern.id, board.id, clip.id, x=1, y=2, width=300)
    service.remove(owner, pattern.id, board.id, clip.id)

    placement = service.place(owner, pattern.id, board.id, clip.id, x=50, y=60)

    assert placement.created is True
    assert (placement.item.x, placement.item.y, placement.item.width) == (50, 60, None)


def test_removing_a_clip_that_is_not_on_the_board_is_refused(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)

    with pytest.raises(ClipNotFoundError) as caught:
        service.remove(owner, pattern.id, board.id, clip.id)

    assert caught.value.code == "clip_not_found"


def test_another_user_cannot_remove_her_clips(
    service: WhiteboardService,
    db_session: Session,
    owner: User,
    other: User,
    pattern: Pattern,
    board: Whiteboard,
) -> None:
    clip = _clip(db_session, owner, pattern)
    service.place(owner, pattern.id, board.id, clip.id, x=1, y=2)

    with pytest.raises(PatternNotFoundError):
        service.remove(other, pattern.id, board.id, clip.id)

    assert len(service.items(owner, pattern.id, board.id)) == 1
