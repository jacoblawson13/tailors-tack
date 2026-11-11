"""Data access for projects and the patterns filed under them.

Every read takes the owner's id. A project is hers through `owner_id`; a filed
pattern is shown only while both the project and the pattern are hers and
neither is in Recently Deleted.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, delete, exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern, ProjectPatternSort, ProjectSort


@dataclass(frozen=True)
class ProjectPage:
    items: list[Project]
    total: int


@dataclass(frozen=True)
class ProjectCounts:
    """What a folder tile shows: how many patterns and folders are directly inside."""

    patterns: int = 0
    folders: int = 0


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
        case ProjectSort.DELETED_AT:
            return [Project.deleted_at.asc(), Project.id.asc()]
        case ProjectSort.DELETED_AT_DESC:
            return [Project.deleted_at.desc(), Project.id.desc()]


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
        ProjectPattern.active.is_(True),
        Project.owner_id == owner_id,
        Project.deleted_at.is_(None),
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
        """One of her projects, unless it is in Recently Deleted."""
        statement = select(Project).where(
            Project.id == project_id, Project.owner_id == owner_id, Project.deleted_at.is_(None)
        )
        return self._db.scalars(statement).one_or_none()

    def get_deleted_for_owner(
        self, owner_id: int, project_id: int, *, cutoff: datetime
    ) -> Project | None:
        """One of her projects in Recently Deleted whose 30 days are not up."""
        statement = select(Project).where(
            Project.id == project_id, Project.owner_id == owner_id, Project.deleted_at > cutoff
        )
        return self._db.scalars(statement).one_or_none()

    def inside(
        self, owner_id: int, project_id: int, *, deleted_at: datetime | None
    ) -> list[Project]:
        """Every folder within one, at any depth, deleted at `deleted_at` (None for live)."""
        found: list[Project] = []
        parents = [project_id]
        while parents:
            deleted = (
                Project.deleted_at.is_(None)
                if deleted_at is None
                else Project.deleted_at == deleted_at
            )
            children = list(
                self._db.scalars(
                    select(Project).where(
                        Project.owner_id == owner_id, Project.parent_id.in_(parents), deleted
                    )
                )
            )
            found += children
            parents = [c.id for c in children]
        return found

    def patterns_in(self, owner_id: int, project_ids: list[int]) -> list[Pattern]:
        """Her patterns in her library filed under any of these projects, each once."""
        # A subquery rather than DISTINCT: PostgreSQL cannot compare the JSON tag column.
        filed = select(ProjectPattern.pattern_id).where(
            ProjectPattern.project_id.in_(project_ids),
            ProjectPattern.active.is_(True),
        )
        statement = (
            select(Pattern)
            .where(
                Pattern.id.in_(filed),
                Pattern.owner_id == owner_id,
                Pattern.deleted_at.is_(None),
            )
            .order_by(Pattern.id)
        )
        return list(self._db.scalars(statement))

    def filed_elsewhere(self, pattern_id: int, project_ids: list[int]) -> bool:
        """Whether a pattern is also in a live project outside these."""
        statement = (
            select(ProjectPattern.project_id)
            .join(Project, ProjectPattern.project_id == Project.id)
            .where(
                ProjectPattern.pattern_id == pattern_id,
                ProjectPattern.project_id.not_in(project_ids),
                ProjectPattern.active.is_(True),
                Project.deleted_at.is_(None),
            )
            .limit(1)
        )
        return self._db.scalar(statement) is not None

    def delete_expired(self, *, cutoff: datetime) -> int:
        """Remove every user's projects deleted at or before `cutoff`, with their links
        to patterns and their notes (`ON DELETE CASCADE`). For the clean-up only."""
        result = self._db.execute(
            delete(Project).where(Project.deleted_at <= cutoff),
            execution_options={"synchronize_session": False},
        )
        return int(getattr(result, "rowcount", 0) or 0)

    def list_for_owner(
        self,
        owner_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
        top_level: bool = False,
        parent_id: int | None = None,
        deleted_after: datetime | None = None,
    ) -> ProjectPage:
        """Her projects. `top_level` keeps only those in no folder; `parent_id` only
        those directly inside that folder.

        With `deleted_after`, her Recently Deleted instead: each folder she deleted
        after that moment, but not the folders inside it that went with it.
        """
        filters: list[ColumnElement[bool]] = [Project.owner_id == owner_id]
        if deleted_after is None:
            filters.append(Project.deleted_at.is_(None))
        else:
            parent = aliased(Project)
            went_with_parent = (
                exists()
                .where(parent.id == Project.parent_id, parent.deleted_at == Project.deleted_at)
                .correlate(Project)
            )
            filters += [Project.deleted_at > deleted_after, ~went_with_parent]
        if top_level:
            filters.append(Project.parent_id.is_(None))
        if parent_id is not None:
            filters.append(Project.parent_id == parent_id)
        if q:
            filters.append(_contains(Project.name, q))
        items, total = self._page(
            select(Project).where(*filters), _project_order(sort), page, page_size
        )
        return ProjectPage(items=items, total=total)

    def counts(self, owner_id: int, project_ids: list[int]) -> dict[int, ProjectCounts]:
        """Patterns (in her library, not Recently Deleted) and folders directly inside
        each project. Counted on every read, never stored."""
        if not project_ids:
            return {}
        patterns: dict[int, int] = {
            project_id: count
            for project_id, count in self._db.execute(
                select(ProjectPattern.project_id, func.count())
                .join(Pattern, ProjectPattern.pattern_id == Pattern.id)
                .where(
                    ProjectPattern.project_id.in_(project_ids),
                    ProjectPattern.active.is_(True),
                    Pattern.owner_id == owner_id,
                    Pattern.deleted_at.is_(None),
                )
                .group_by(ProjectPattern.project_id)
            )
        }
        folders: dict[int, int] = {
            parent_id: count
            for parent_id, count in self._db.execute(
                select(Project.parent_id, func.count())
                .where(
                    Project.parent_id.in_(project_ids),
                    Project.owner_id == owner_id,
                    Project.deleted_at.is_(None),
                )
                .group_by(Project.parent_id)
            )
            if parent_id is not None
        }
        return {
            project_id: ProjectCounts(
                patterns=patterns.get(project_id, 0), folders=folders.get(project_id, 0)
            )
            for project_id in project_ids
        }

    # --- Patterns filed under projects -------------------------------------------

    def file(self, filed: ProjectPattern) -> ProjectPattern:
        self._db.add(filed)
        self._db.flush()
        return filed

    def unfile(self, filed: ProjectPattern) -> None:
        filed.active = False
        self._db.flush()

    def get_any_filing(self, project_id: int, pattern_id: int) -> ProjectPattern | None:
        return self._db.get(ProjectPattern, (project_id, pattern_id))

    def get_filed(self, owner_id: int, project_id: int, pattern_id: int) -> ProjectPattern | None:
        statement = _filed().where(
            ProjectPattern.project_id == project_id,
            ProjectPattern.pattern_id == pattern_id,
            *_filed_visible_to(owner_id),
        )
        return self._db.scalars(statement).unique().one_or_none()

    def is_filed(self, project_id: int, pattern_id: int) -> bool:
        """Only active filings block adding a pattern again."""
        filed = self.get_any_filing(project_id, pattern_id)
        return filed is not None and filed.active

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
        """The projects one pattern is actively filed under."""
        filters = [ProjectPattern.pattern_id == pattern_id, *_filed_visible_to(owner_id)]
        if q:
            filters.append(
                or_(
                    _contains(Project.name, q),
                    _contains(ProjectPattern.size, q),
                )
            )
        items, total = self._page(_filed().where(*filters), _project_order(sort), page, page_size)
        return FiledPage(items=items, total=total)
