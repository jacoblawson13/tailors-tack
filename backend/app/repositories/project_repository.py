"""Data access for projects and the patterns filed under them.

Every read takes the owner's id. A project is hers through `owner_id`; a filed
pattern is shown only while both the project and the pattern are hers and the
pattern is in her library (not in Recently Deleted).
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern, ProjectPatternSort, ProjectSort


@dataclass(frozen=True)
class ProjectPage:
    items: list[Project]
    total: int


@dataclass(frozen=True)
class FiledPage:
    items: list[ProjectPattern]
    total: int


def _contains(column: Any, needle: str) -> ColumnElement[bool]:
    """Case-insensitive "contains", with % and _ taken literally."""
    result: ColumnElement[bool] = func.lower(column).contains(needle.lower(), autoescape=True)
    return result


def _project_order(sort: ProjectSort) -> list[ColumnElement[Any]]:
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


def _filed_order(sort: ProjectPatternSort) -> list[ColumnElement[Any]]:
    match sort:
        case ProjectPatternSort.CREATED_AT:
            return [ProjectPattern.created_at.asc(), Pattern.id.asc()]
        case ProjectPatternSort.CREATED_AT_DESC:
            return [ProjectPattern.created_at.desc(), Pattern.id.desc()]
        case ProjectPatternSort.TITLE:
            return [func.lower(Pattern.title).asc(), Pattern.id.asc()]
        case ProjectPatternSort.TITLE_DESC:
            return [func.lower(Pattern.title).desc(), Pattern.id.desc()]


def _filed_visible_to(owner_id: int) -> list[ColumnElement[bool]]:
    return [
        Project.owner_id == owner_id,
        Pattern.owner_id == owner_id,
        Pattern.deleted_at.is_(None),
    ]


def _filed() -> Any:
    return (
        select(ProjectPattern)
        .join(Project, ProjectPattern.project_id == Project.id)
        .join(Pattern, ProjectPattern.pattern_id == Pattern.id)
    )


class ProjectRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def _page(self, base: Any, order: list[ColumnElement[Any]], page: int, page_size: int) -> Any:
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*order).limit(page_size).offset((page - 1) * page_size)
        return list(self._db.scalars(statement).unique()), total

    # --- Projects ------------------------------------------------------------------

    def add(self, project: Project) -> Project:
        self._db.add(project)
        self._db.flush()
        return project

    def get_for_owner(self, owner_id: int, project_id: int) -> Project | None:
        statement = select(Project).where(Project.id == project_id, Project.owner_id == owner_id)
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> ProjectPage:
        filters: list[ColumnElement[bool]] = [Project.owner_id == owner_id]
        if q:
            filters.append(or_(_contains(Project.name, q), _contains(Project.fabric, q)))
        items, total = self._page(
            select(Project).where(*filters), _project_order(sort), page, page_size
        )
        return ProjectPage(items=items, total=total)

    # --- Patterns filed under projects -------------------------------------------

    def file(self, filed: ProjectPattern) -> ProjectPattern:
        self._db.add(filed)
        self._db.flush()
        return filed

    def unfile(self, filed: ProjectPattern) -> None:
        self._db.delete(filed)
        self._db.flush()

    def get_filed(self, owner_id: int, project_id: int, pattern_id: int) -> ProjectPattern | None:
        statement = _filed().where(
            ProjectPattern.project_id == project_id,
            ProjectPattern.pattern_id == pattern_id,
            *_filed_visible_to(owner_id),
        )
        return self._db.scalars(statement).unique().one_or_none()

    def is_filed(self, project_id: int, pattern_id: int) -> bool:
        """Whether the link exists at all, even while the pattern is in Recently Deleted."""
        return self._db.get(ProjectPattern, (project_id, pattern_id)) is not None

    def list_patterns_in_project(
        self,
        owner_id: int,
        project_id: int,
        *,
        q: str | None,
        sort: ProjectPatternSort,
        page: int,
        page_size: int,
    ) -> FiledPage:
        """The patterns filed under one project, searched by title and size."""
        filters = [ProjectPattern.project_id == project_id, *_filed_visible_to(owner_id)]
        if q:
            filters.append(or_(_contains(Pattern.title, q), _contains(ProjectPattern.size, q)))
        items, total = self._page(_filed().where(*filters), _filed_order(sort), page, page_size)
        return FiledPage(items=items, total=total)

    def list_projects_for_pattern(
        self,
        owner_id: int,
        pattern_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> FiledPage:
        """The projects one pattern is filed under, searched by name, size and fabric."""
        filters = [ProjectPattern.pattern_id == pattern_id, *_filed_visible_to(owner_id)]
        if q:
            filters.append(
                or_(
                    _contains(Project.name, q),
                    _contains(ProjectPattern.size, q),
                    _contains(Project.fabric, q),
                )
            )
        items, total = self._page(_filed().where(*filters), _project_order(sort), page, page_size)
        return FiledPage(items=items, total=total)
