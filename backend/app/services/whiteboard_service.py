"""Whiteboard rules: she arranges her own pattern's clips on that pattern's boards.

No HTTP here.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError, WhiteboardNotFoundError
from app.models.types import utc_now
from app.models.user import User
from app.models.whiteboard import Whiteboard, WhiteboardItem, WhiteboardSort
from app.repositories.clip_repository import ClipRepository
from app.repositories.pattern_repository import PatternRepository
from app.repositories.whiteboard_repository import WhiteboardPage, WhiteboardRepository


@dataclass(frozen=True)
class Placement:
    item: WhiteboardItem
    #: True the first time the clip is put somewhere on this board.
    created: bool


class WhiteboardService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._whiteboards = WhiteboardRepository(db)
        self._clips = ClipRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern is reported as not found, like one that never existed."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def list(
        self,
        owner: User,
        pattern_id: int,
        *,
        q: str | None,
        sort: WhiteboardSort,
        page: int,
        page_size: int,
    ) -> WhiteboardPage:
        self._require_pattern(owner, pattern_id)
        return self._whiteboards.list_for_owner(
            owner.id, pattern_id, q=q, sort=sort, page=page, page_size=page_size
        )

    def get(self, owner: User, pattern_id: int, whiteboard_id: int) -> Whiteboard:
        self._require_pattern(owner, pattern_id)
        whiteboard = self._whiteboards.get_for_owner(owner.id, pattern_id, whiteboard_id)
        if whiteboard is None:
            raise WhiteboardNotFoundError(f"Whiteboard {whiteboard_id} does not exist.")
        return whiteboard

    def items(self, owner: User, pattern_id: int, whiteboard_id: int) -> Sequence[WhiteboardItem]:
        whiteboard = self.get(owner, pattern_id, whiteboard_id)
        return self._whiteboards.items(whiteboard.id)

    def get_item(
        self, owner: User, pattern_id: int, whiteboard_id: int, clip_id: int
    ) -> WhiteboardItem:
        whiteboard = self.get(owner, pattern_id, whiteboard_id)
        item = self._whiteboards.get_item(whiteboard.id, clip_id)
        if item is None:
            raise ClipNotFoundError(f"Clip {clip_id} is not on whiteboard {whiteboard_id}.")
        return item

    def place(
        self,
        owner: User,
        pattern_id: int,
        whiteboard_id: int,
        clip_id: int,
        *,
        x: float,
        y: float,
        width: float | None = None,
    ) -> Placement:
        """Put a clip at (x, y) on the board, `width` pixels wide, where it stays (AT-3.6).

        A null width means the clip's printed size.

        Only clips from the board's own pattern can go on it, and never a deleted one.
        """
        whiteboard = self.get(owner, pattern_id, whiteboard_id)
        if self._clips.get_for_owner(owner.id, pattern_id, clip_id) is None:
            raise ClipNotFoundError(f"Clip {clip_id} does not exist.")

        item = self._whiteboards.get_item(whiteboard.id, clip_id)
        created = item is None
        if item is None:
            item = self._whiteboards.add_item(
                WhiteboardItem(whiteboard_id=whiteboard.id, clip_id=clip_id, x=x, y=y, width=width)
            )
        else:
            item.x = x
            item.y = y
            item.width = width
            item.moved_at = utc_now()
        self._db.commit()
        return Placement(item=item, created=created)

    def remove(self, owner: User, pattern_id: int, whiteboard_id: int, clip_id: int) -> None:
        """Take a clip off the board and back to the sidebar. The clip itself is kept.

        Its saved spot and size go with it, so placing it again starts fresh. A clip
        that is not on the board is reported as not found, as when reading its spot.
        """
        item = self.get_item(owner, pattern_id, whiteboard_id, clip_id)
        self._whiteboards.remove_item(item)
        self._db.commit()
