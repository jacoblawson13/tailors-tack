"""Data access for patterns.

Every query takes `owner_id`. There is deliberately no method that can read
a pattern without knowing whose it is, so "see someone else's pattern" cannot
happen by forgetting a filter.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.pattern import Pattern, PatternSort


@dataclass(frozen=True)
class PatternPage:
    items: list[Pattern]
    total: int


def _order_by(sort: PatternSort) -> list[ColumnElement[Any]]:
    # Titles and designers sort the way people read them, ignoring case.
    # Patterns with no designer go last in both directions.
    # `id` breaks ties so page boundaries are stable.
    match sort:
        case PatternSort.TITLE:
            return [func.lower(Pattern.title).asc(), Pattern.id.asc()]
        case PatternSort.TITLE_DESC:
            return [func.lower(Pattern.title).desc(), Pattern.id.desc()]
        case PatternSort.DESIGNER:
            return [func.lower(Pattern.designer).asc().nulls_last(), Pattern.id.asc()]
        case PatternSort.DESIGNER_DESC:
            return [func.lower(Pattern.designer).desc().nulls_last(), Pattern.id.desc()]
        case PatternSort.CREATED_AT:
            return [Pattern.created_at.asc(), Pattern.id.asc()]
        case PatternSort.CREATED_AT_DESC:
            return [Pattern.created_at.desc(), Pattern.id.desc()]


class PatternRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, pattern: Pattern) -> Pattern:
        self._db.add(pattern)
        self._db.flush()
        return pattern

    def get_for_owner(self, owner_id: int, pattern_id: int) -> Pattern | None:
        statement = select(Pattern).where(Pattern.id == pattern_id, Pattern.owner_id == owner_id)
        return self._db.scalars(statement).one_or_none()
    
    def set_last_viewed_page_for_owner(
        self, owner_id: int, pattern_id: int, page: int
    ) -> Pattern | None:
        pattern = self.get_for_owner(owner_id, pattern_id)
        if pattern is None:
            return None

        pattern.last_viewed_page = page
        self._db.flush()
        return pattern

    def title_exists_for_owner(self, owner_id: int, title: str) -> bool:
        """Exact, case-sensitive match (product owner rule)."""
        statement = select(Pattern.id).where(Pattern.owner_id == owner_id, Pattern.title == title)
        return self._db.scalars(statement).first() is not None

    def list_for_owner(
        self, owner_id: int, *, q: str | None, sort: PatternSort, page: int, page_size: int
    ) -> PatternPage:
        filters: list[ColumnElement[bool]] = [Pattern.owner_id == owner_id]
        if q:
            # Case-insensitive "contains". autoescape stops % and _ in her search
            # from acting as SQL wildcards ("50% wool" means 50% wool).
            needle = q.lower()
            filters.append(
                or_(
                    func.lower(Pattern.title).contains(needle, autoescape=True),
                    func.lower(Pattern.designer).contains(needle, autoescape=True),
                )
            )

        total = self._db.scalar(select(func.count()).select_from(Pattern).where(*filters)) or 0
        statement = (
            select(Pattern)
            .where(*filters)
            .order_by(*_order_by(sort))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        return PatternPage(items=list(self._db.scalars(statement)), total=total)
