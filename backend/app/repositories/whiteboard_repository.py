"""Data access for whiteboards and the clips placed on them.

As with clips, every read takes the owner's id and joins through the pattern,
so nothing here can read a board without knowing whose it is. Items for
deleted clips are invisible.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from app.models.clip import Clip
from app.models.pattern import Pattern
from app.models.whiteboard import Whiteboard, WhiteboardItem, WhiteboardSort


@dataclass(frozen=True)
class WhiteboardPage:
    items: list[Whiteboard]
    total: int


def _order_by(sort: WhiteboardSort) -> list[ColumnElement[Any]]:
    match sort:
        case WhiteboardSort.CREATED_AT:
            return [Whiteboard.created_at.asc(), Whiteboard.id.asc()]
        case WhiteboardSort.CREATED_AT_DESC:
            return [Whiteboard.created_at.desc(), Whiteboard.id.desc()]
        case WhiteboardSort.NAME:
            return [func.lower(Whiteboard.name).asc(), Whiteboard.id.asc()]
        case WhiteboardSort.NAME_DESC:
            return [func.lower(Whiteboard.name).desc(), Whiteboard.id.desc()]


def _visible_to(owner_id: int, pattern_id: int) -> list[ColumnElement[bool]]:
    return [Whiteboard.pattern_id == pattern_id, Pattern.owner_id == owner_id]


class WhiteboardRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, whiteboard: Whiteboard) -> Whiteboard:
        self._db.add(whiteboard)
        self._db.flush()
        return whiteboard

    def get_for_owner(
        self, owner_id: int, pattern_id: int, whiteboard_id: int
    ) -> Whiteboard | None:
        statement = (
            select(Whiteboard)
            .join(Pattern, Whiteboard.pattern_id == Pattern.id)
            .where(Whiteboard.id == whiteboard_id, *_visible_to(owner_id, pattern_id))
        )
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        pattern_id: int,
        *,
        q: str | None,
        sort: WhiteboardSort,
        page: int,
        page_size: int,
    ) -> WhiteboardPage:
        filters = _visible_to(owner_id, pattern_id)
        if q:
            filters.append(func.lower(Whiteboard.name).contains(q.lower(), autoescape=True))
        base = select(Whiteboard).join(Pattern, Whiteboard.pattern_id == Pattern.id).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        return WhiteboardPage(items=list(self._db.scalars(statement)), total=total)

    def items(self, whiteboard_id: int) -> list[WhiteboardItem]:
        """The board's placed clips, least recently moved first: the drawing order."""
        statement = (
            select(WhiteboardItem)
            .join(Clip, WhiteboardItem.clip_id == Clip.id)
            .where(WhiteboardItem.whiteboard_id == whiteboard_id, Clip.is_deleted.is_(False))
            .order_by(WhiteboardItem.moved_at.asc(), WhiteboardItem.id.asc())
        )
        return list(self._db.scalars(statement))

    def get_item(self, whiteboard_id: int, clip_id: int) -> WhiteboardItem | None:
        statement = (
            select(WhiteboardItem)
            .join(Clip, WhiteboardItem.clip_id == Clip.id)
            .where(
                WhiteboardItem.whiteboard_id == whiteboard_id,
                WhiteboardItem.clip_id == clip_id,
                Clip.is_deleted.is_(False),
            )
        )
        return self._db.scalars(statement).one_or_none()

    def add_item(self, item: WhiteboardItem) -> WhiteboardItem:
        self._db.add(item)
        self._db.flush()
        return item

    def remove_item(self, item: WhiteboardItem) -> None:
        self._db.delete(item)
        self._db.flush()
