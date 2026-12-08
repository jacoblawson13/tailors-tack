"""Data access for pattern folders (`PatternGroup`).

Every query takes `owner_id`, as with patterns. A folder "is in her library" when
at least one of its files is: a folder whose files are all in Recently Deleted
is hidden, and comes back when one of them is restored.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.pattern import Pattern, PatternKind
from app.models.pattern_group import PatternGroup
from app.models.project import Project, ProjectPattern


class PatternGroupSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    NAME = "name"
    NAME_DESC = "-name"
    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"


@dataclass(frozen=True)
class GroupSummary:
    """A folder with what is worked out from its files (never stored)."""

    group: PatternGroup
    file_count: int
    # The kinds of its files, each once, in PatternKind order.
    kinds: list[PatternKind]
    # The file whose first page stands for the folder: its first Pattern file, else
    # its first file of any kind (by upload order). None for an empty folder.
    cover_pattern_id: int | None = None


@dataclass(frozen=True)
class GroupPage:
    items: list[GroupSummary]
    total: int


def _order_by(sort: PatternGroupSort) -> list[ColumnElement[Any]]:
    match sort:
        case PatternGroupSort.NAME:
            return [func.lower(PatternGroup.name).asc(), PatternGroup.id.asc()]
        case PatternGroupSort.NAME_DESC:
            return [func.lower(PatternGroup.name).desc(), PatternGroup.id.desc()]
        case PatternGroupSort.CREATED_AT:
            return [PatternGroup.created_at.asc(), PatternGroup.id.asc()]
        case PatternGroupSort.CREATED_AT_DESC:
            return [PatternGroup.created_at.desc(), PatternGroup.id.desc()]


def _in_library(group_id: Any) -> ColumnElement[bool]:
    return (
        select(Pattern.id)
        .where(Pattern.group_id == group_id, Pattern.deleted_at.is_(None))
        .exists()
    )


class PatternGroupRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, group: PatternGroup) -> PatternGroup:
        self._db.add(group)
        self._db.flush()
        return group

    def delete(self, group: PatternGroup) -> None:
        """Removes the row. Its files, trashed ones included, become files on their own."""
        self._db.delete(group)
        self._db.flush()

    def get_for_owner(self, owner_id: int, group_id: int) -> PatternGroup | None:
        """One of her folders with at least one file in her library."""
        statement = select(PatternGroup).where(
            PatternGroup.id == group_id,
            PatternGroup.owner_id == owner_id,
            _in_library(PatternGroup.id),
        )
        return self._db.scalars(statement).one_or_none()

    def get_by_name(self, owner_id: int, name: str) -> PatternGroup | None:
        """Exact match, hidden folders included (the name is still taken in the table)."""
        statement = select(PatternGroup).where(
            PatternGroup.owner_id == owner_id, PatternGroup.name == name
        )
        return self._db.scalars(statement).one_or_none()

    def has_library_files(self, group_id: int) -> bool:
        statement = select(_in_library(group_id))
        return bool(self._db.scalar(statement))

    def all_files(self, group_id: int) -> list[Pattern]:
        """Every file in the folder, Recently Deleted ones included."""
        statement = select(Pattern).where(Pattern.group_id == group_id).order_by(Pattern.id)
        return list(self._db.scalars(statement).unique())

    def library_files(self, group_id: int) -> list[Pattern]:
        statement = (
            select(Pattern)
            .where(Pattern.group_id == group_id, Pattern.deleted_at.is_(None))
            .order_by(Pattern.id)
        )
        return list(self._db.scalars(statement).unique())

    def project_ids(self, owner_id: int, group_id: int) -> list[int]:
        """Her projects (not deleted) that hold at least one of its library files."""
        statement = (
            select(ProjectPattern.project_id)
            .join(Project, ProjectPattern.project_id == Project.id)
            .join(Pattern, ProjectPattern.pattern_id == Pattern.id)
            .where(
                ProjectPattern.active.is_(True),
                Project.owner_id == owner_id,
                Project.deleted_at.is_(None),
                Pattern.group_id == group_id,
                Pattern.deleted_at.is_(None),
            )
            .distinct()
            .order_by(ProjectPattern.project_id)
        )
        return list(self._db.scalars(statement))

    def summarize(self, groups: Sequence[PatternGroup]) -> list[GroupSummary]:
        ids = [group.id for group in groups]
        counts: dict[int, int] = {}
        kinds: dict[int, set[PatternKind]] = {}
        covers: dict[int, tuple[bool, int]] = {}
        if ids:
            rows = self._db.execute(
                select(PatternGroup.id, Pattern.kind, Pattern.id)
                .join(Pattern, Pattern.group_id == PatternGroup.id)
                .where(PatternGroup.id.in_(ids), Pattern.deleted_at.is_(None))
            ).all()
            for group_id, kind, pattern_id in rows:
                counts[group_id] = counts.get(group_id, 0) + 1
                kinds.setdefault(group_id, set()).add(PatternKind(kind))
                # Smallest wins: a Pattern file (False) before any other, then oldest.
                rank = (PatternKind(kind) is not PatternKind.PATTERN, pattern_id)
                if group_id not in covers or rank < covers[group_id]:
                    covers[group_id] = rank
        order = list(PatternKind)
        return [
            GroupSummary(
                group=group,
                file_count=counts.get(group.id, 0),
                kinds=sorted(kinds.get(group.id, set()), key=order.index),
                cover_pattern_id=covers[group.id][1] if group.id in covers else None,
            )
            for group in groups
        ]

    def list_for_owner(
        self,
        owner_id: int,
        *,
        q: str | None,
        sort: PatternGroupSort,
        page: int,
        page_size: int,
    ) -> GroupPage:
        """Her folders in her library. `q` searches the folder name and its files'
        titles and designers, ignoring case."""
        filters: list[ColumnElement[bool]] = [
            PatternGroup.owner_id == owner_id,
            _in_library(PatternGroup.id),
        ]
        q = q.strip() if q else None
        if q:
            needle = q.lower()
            filters.append(
                or_(
                    func.lower(PatternGroup.name).contains(needle, autoescape=True),
                    select(Pattern.id)
                    .where(
                        Pattern.group_id == PatternGroup.id,
                        Pattern.deleted_at.is_(None),
                        or_(
                            func.lower(Pattern.title).contains(needle, autoescape=True),
                            func.lower(Pattern.designer).contains(needle, autoescape=True),
                        ),
                    )
                    .exists(),
                )
            )
        base = select(PatternGroup).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        groups = list(self._db.scalars(statement))
        return GroupPage(items=self.summarize(groups), total=total)
