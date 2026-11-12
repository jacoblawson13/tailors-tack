"""Data access for strokes (lines drawn on the PDF).

Every query takes the owner's id and joins through the stroke's pattern, as
for clips and notes, so nothing can read a stroke without knowing whose it is.
Erased strokes are invisible to every read except the one undo uses.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.stroke import Stroke, StrokeSort


@dataclass(frozen=True)
class StrokePage:
    items: list[Stroke]
    total: int


def _order_by(sort: StrokeSort) -> list[ColumnElement[Any]]:
    # `id` breaks ties so page boundaries are stable. Oldest first is drawing
    # order: a later line is painted over an earlier one.
    match sort:
        case StrokeSort.CREATED_AT:
            return [Stroke.created_at.asc(), Stroke.id.asc()]
        case StrokeSort.CREATED_AT_DESC:
            return [Stroke.created_at.desc(), Stroke.id.desc()]


def _owned_by(owner_id: int, pattern_id: int) -> list[ColumnElement[bool]]:
    return [Stroke.pattern_id == pattern_id, Pattern.owner_id == owner_id]


class StrokeRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, stroke: Stroke) -> Stroke:
        self._db.add(stroke)
        self._db.flush()
        return stroke

    def get_for_owner(
        self, owner_id: int, pattern_id: int, stroke_id: int, *, include_erased: bool = False
    ) -> Stroke | None:
        filters = [Stroke.id == stroke_id, *_owned_by(owner_id, pattern_id)]
        if not include_erased:
            filters.append(Stroke.is_deleted.is_(False))
        statement = select(Stroke).join(Pattern, Stroke.pattern_id == Pattern.id).where(*filters)
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        pattern_id: int,
        *,
        page_number: int | None,
        sort: StrokeSort,
        page: int,
        page_size: int,
    ) -> StrokePage:
        filters = [*_owned_by(owner_id, pattern_id), Stroke.is_deleted.is_(False)]
        if page_number is not None:
            filters.append(Stroke.page_number == page_number)

        base = select(Stroke).join(Pattern, Stroke.pattern_id == Pattern.id).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        return StrokePage(items=list(self._db.scalars(statement)), total=total)

    def list_for_pattern(self, owner_id: int, pattern_id: int) -> list[Stroke]:
        """Every line still showing on every page of one pattern, in drawing order."""
        statement = (
            select(Stroke)
            .join(Pattern, Stroke.pattern_id == Pattern.id)
            .where(*_owned_by(owner_id, pattern_id), Stroke.is_deleted.is_(False))
            .order_by(*_order_by(StrokeSort.CREATED_AT))
        )
        return list(self._db.scalars(statement))

    def list_on_page(self, owner_id: int, pattern_id: int, page_number: int) -> list[Stroke]:
        """Every line still showing on one page, in drawing order."""
        statement = (
            select(Stroke)
            .join(Pattern, Stroke.pattern_id == Pattern.id)
            .where(
                *_owned_by(owner_id, pattern_id),
                Stroke.page_number == page_number,
                Stroke.is_deleted.is_(False),
            )
            .order_by(*_order_by(StrokeSort.CREATED_AT))
        )
        return list(self._db.scalars(statement))
