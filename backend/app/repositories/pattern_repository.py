"""Data access for patterns.

Every query takes `owner_id`. There is deliberately no method that can read
a pattern without knowing whose it is, so "see someone else's pattern" cannot
happen by forgetting a filter. The one exception is `list_expired`, used only by
the daily clean-up, which removes expired patterns for every user.

"In her library" means `deleted_at` is null. "In Recently Deleted" means it was
deleted after `cutoff` (now minus the waiting period), so a pattern leaves
Recently Deleted the moment its time is up, whether or not the clean-up has run.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.clip import Clip
from app.models.pattern import Pattern, PatternSort
from app.repositories.tag_search import tag_matches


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
        case PatternSort.DELETED_AT:
            return [Pattern.deleted_at.asc(), Pattern.id.asc()]
        case PatternSort.DELETED_AT_DESC:
            return [Pattern.deleted_at.desc(), Pattern.id.desc()]


class PatternRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, pattern: Pattern) -> Pattern:
        self._db.add(pattern)
        self._db.flush()
        return pattern

    def delete(self, pattern: Pattern) -> None:
        """Removes the row for good. Its clips and whiteboard go with it (ON DELETE CASCADE)."""
        self._db.delete(pattern)
        self._db.flush()

    def get_for_owner(self, owner_id: int, pattern_id: int) -> Pattern | None:
        """A pattern in her library. Deleted patterns are not returned."""
        statement = select(Pattern).where(
            Pattern.id == pattern_id, Pattern.owner_id == owner_id, Pattern.deleted_at.is_(None)
        )
        return self._db.scalars(statement).one_or_none()

    def get_deleted_for_owner(
        self, owner_id: int, pattern_id: int, *, cutoff: datetime
    ) -> Pattern | None:
        """A pattern in her Recently Deleted, deleted after `cutoff`."""
        statement = select(Pattern).where(
            Pattern.id == pattern_id, Pattern.owner_id == owner_id, Pattern.deleted_at > cutoff
        )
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

    def title_exists_for_owner(
        self, owner_id: int, title: str, *, except_id: int | None = None
    ) -> bool:
        """Exact, case-sensitive match (product owner rule), among patterns in her library.

        `except_id` leaves out one pattern, so renaming a pattern to its own title is allowed.
        """
        statement = select(Pattern.id).where(
            Pattern.owner_id == owner_id, Pattern.title == title, Pattern.deleted_at.is_(None)
        )
        if except_id is not None:
            statement = statement.where(Pattern.id != except_id)
        return self._db.scalars(statement).first() is not None

    def designer_tags_for_owner(self, owner_id: int) -> list[list[str]]:
        statement = (
            select(Pattern.designer_tags)
            .where(Pattern.owner_id == owner_id, Pattern.deleted_at.is_(None))
            .order_by(Pattern.id)
        )
        return list(self._db.scalars(statement))

    def kind_names_for_owner(self, owner_id: int) -> list[str]:
        """Every name she gave an "other" PDF in her library, repeats included."""
        statement = (
            select(Pattern.kind_name)
            .where(
                Pattern.owner_id == owner_id,
                Pattern.deleted_at.is_(None),
                Pattern.kind_name.is_not(None),
            )
            .order_by(Pattern.id)
        )
        return [name for name in self._db.scalars(statement) if name is not None]

    def list_expired(self, *, cutoff: datetime) -> list[Pattern]:
        """Every user's patterns deleted at or before `cutoff`. For the clean-up only."""
        statement = select(Pattern).where(Pattern.deleted_at <= cutoff).order_by(Pattern.id)
        return list(self._db.scalars(statement))

    def list_for_owner(
        self,
        owner_id: int,
        *,
        q: str | None,
        sort: PatternSort,
        page: int,
        page_size: int,
        deleted_after: datetime | None = None,
        available_offline: bool | None = None,
        group_id: int | None = None,
        grouped: bool | None = None,
    ) -> PatternPage:
        """Her library, or with `deleted_after` set, her Recently Deleted.

        `available_offline` keeps only those she did (True) or did not (False) choose
        to make available offline.
        """
        filters: list[ColumnElement[bool]] = [Pattern.owner_id == owner_id]
        if available_offline is not None:
            filters.append(Pattern.available_offline.is_(available_offline))
        if group_id is not None:
            filters.append(Pattern.group_id == group_id)
        if grouped is not None:
            filters.append(Pattern.group_id.is_not(None) if grouped else Pattern.group_id.is_(None))
        if deleted_after is None:
            filters.append(Pattern.deleted_at.is_(None))
        else:
            filters.append(Pattern.deleted_at > deleted_after)
        q = q.strip() if q else None
        if q:
            # Case-insensitive "contains". autoescape stops % and _ in her search
            # from acting as SQL wildcards ("50% wool" means 50% wool).
            needle = q.lower()
            filters.append(
                or_(
                    func.lower(Pattern.title).contains(needle, autoescape=True),
                    func.lower(Pattern.designer).contains(needle, autoescape=True),
                    tag_matches(self._db, Pattern.designer_tags, q),
                    select(Clip.id)
                    .where(
                        Clip.pattern_id == Pattern.id,
                        Clip.is_deleted.is_(False),
                        tag_matches(self._db, Clip.tags, q),
                    )
                    .exists(),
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
