"""Data access for clips.

Every query takes the owner's id and joins through the clip's pattern. As with
patterns, there is no method that can read a clip without knowing whose it is.
Deleted clips are invisible to every read.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.clip import Clip, ClipSort
from app.models.pattern import Pattern
from app.repositories.tag_search import tag_matches


@dataclass(frozen=True)
class ClipPage:
    items: list[Clip]
    total: int


def _order_by(sort: ClipSort) -> list[ColumnElement[Any]]:
    # Untitled clips go last in both title orders. `id` breaks ties so page
    # boundaries are stable.
    match sort:
        case ClipSort.CREATED_AT:
            return [Clip.created_at.asc(), Clip.id.asc()]
        case ClipSort.CREATED_AT_DESC:
            return [Clip.created_at.desc(), Clip.id.desc()]
        case ClipSort.TITLE:
            return [func.lower(Clip.title).asc().nulls_last(), Clip.id.asc()]
        case ClipSort.TITLE_DESC:
            return [func.lower(Clip.title).desc().nulls_last(), Clip.id.desc()]
        case ClipSort.PAGE:
            return [Clip.page_number.asc(), Clip.id.asc()]
        case ClipSort.PAGE_DESC:
            return [Clip.page_number.desc(), Clip.id.desc()]


def _visible_to(owner_id: int, pattern_id: int | None) -> list[ColumnElement[bool]]:
    return [
        *([Clip.pattern_id == pattern_id] if pattern_id is not None else []),
        Pattern.deleted_at.is_(None),
        Pattern.owner_id == owner_id,
        Clip.is_deleted.is_(False),
    ]


class ClipRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, clip: Clip) -> Clip:
        self._db.add(clip)
        self._db.flush()
        return clip

    def get_for_owner(self, owner_id: int, pattern_id: int, clip_id: int) -> Clip | None:
        statement = (
            select(Clip)
            .join(Pattern, Clip.pattern_id == Pattern.id)
            .where(Clip.id == clip_id, *_visible_to(owner_id, pattern_id))
        )
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        pattern_id: int | None,
        *,
        q: str | None,
        sort: ClipSort,
        page: int,
        page_size: int,
        tag: str | None = None,
    ) -> ClipPage:
        filters = _visible_to(owner_id, pattern_id)
        q = q.strip() if q else None
        if q:
            filters.append(
                or_(
                    func.lower(Clip.title).contains(q.lower(), autoescape=True),
                    func.lower(Pattern.title).contains(q.lower(), autoescape=True),
                    func.lower(Pattern.designer).contains(q.lower(), autoescape=True),
                    tag_matches(self._db, Clip.tags, q),
                    tag_matches(self._db, Pattern.designer_tags, q),
                )
            )
        if tag and tag.strip():
            filters.append(tag_matches(self._db, Clip.tags, tag.strip(), exact=True))

        base = select(Clip).join(Pattern, Clip.pattern_id == Pattern.id).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        return ClipPage(items=list(self._db.scalars(statement)), total=total)
