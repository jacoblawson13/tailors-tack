"""Data access for projects.

As with clips and notes, every read takes the owner's id and joins through the
project's pattern, so nothing here can read a project without knowing whose it is.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.project import Project, ProjectSort


@dataclass(frozen=True)
class ProjectPage:
    items: list[Project]
    total: int


def _order_by(sort: ProjectSort) -> list[ColumnElement[Any]]:
    # `id` breaks ties so page boundaries are stable.
    match sort:
        case ProjectSort.CREATED_AT:
            return [Project.created_at.asc(), Project.id.asc()]
        case ProjectSort.CREATED_AT_DESC:
            return [Project.created_at.desc(), Project.id.desc()]
        case ProjectSort.NAME:
            return [func.lower(Project.name).asc(), Project.id.asc()]
        case ProjectSort.NAME_DESC:
            return [func.lower(Project.name).desc(), Project.id.desc()]


def _visible_to(owner_id: int, pattern_id: int) -> list[ColumnElement[bool]]:
    return [Project.pattern_id == pattern_id, Pattern.owner_id == owner_id]


class ProjectRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, project: Project) -> Project:
        self._db.add(project)
        self._db.flush()
        return project

    def get_for_owner(self, owner_id: int, pattern_id: int, project_id: int) -> Project | None:
        statement = (
            select(Project)
            .join(Pattern, Project.pattern_id == Pattern.id)
            .where(Project.id == project_id, *_visible_to(owner_id, pattern_id))
        )
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        pattern_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> ProjectPage:
        filters = _visible_to(owner_id, pattern_id)
        if q:
            # Case-insensitive "contains" over name, size and fabric, with % and _ literal.
            needle = q.lower()
            filters.append(
                or_(
                    func.lower(Project.name).contains(needle, autoescape=True),
                    func.lower(Project.size).contains(needle, autoescape=True),
                    func.lower(Project.fabric).contains(needle, autoescape=True),
                )
            )

        base = select(Project).join(Pattern, Project.pattern_id == Pattern.id).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        return ProjectPage(items=list(self._db.scalars(statement)), total=total)
