"""Project rules: a project is something she is making from one or more of her own
patterns, and only she can see it. A pattern can be filed under any number of
her projects, once each. Projects work like folders: one can sit inside another,
to any depth, but never inside itself or a folder within it.

No HTTP here.
"""

import builtins
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.errors import (
    AlreadyAvailableOfflineError,
    NotAvailableOfflineError,
    PatternAlreadyInProjectError,
    PatternNotFoundError,
    PatternNotInProjectError,
    ProjectMoveCycleError,
    ProjectNotDeletedError,
    ProjectNotFoundError,
)
from app.models.pattern import RECENTLY_DELETED_FOR
from app.models.project import (
    Project,
    ProjectMaterial,
    ProjectPattern,
    ProjectPatternSort,
    ProjectSort,
)
from app.models.types import utc_now
from app.models.user import User
from app.repositories.checklist_repository import ChecklistRepository
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import (
    FiledPage,
    ProjectCounts,
    ProjectPage,
    ProjectRepository,
)
from app.services.checklist_service import add_starter_steps


@dataclass(frozen=True)
class DeleteResult:
    """What deleting a folder did, so she can be told."""

    project: Project
    # Folders inside it that went to Recently Deleted with it.
    folders: int
    # Titles of the patterns that were in them. They all stay in her library.
    kept: list[str] = field(default_factory=list)


def _cutoff(now: datetime) -> datetime:
    """Projects deleted at or before this moment have used up their 30 days."""
    return now - RECENTLY_DELETED_FOR


class ProjectService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._projects = ProjectRepository(db)
        self._patterns = PatternRepository(db)
        self._steps = ChecklistRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern, or one in Recently Deleted, is reported as not found."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    # --- Projects ------------------------------------------------------------------

    def create(self, owner: User, *, name: str, parent_id: int | None = None) -> Project:
        """Any number of projects, even with the same name (AT-7.2), at the top level
        or inside one of her folders."""
        if parent_id is not None:
            self.get(owner, parent_id)
        project = self._projects.add(Project(owner_id=owner.id, name=name, parent_id=parent_id))
        add_starter_steps(self._steps, project.id)
        self._db.commit()
        return project

    def list(
        self,
        owner: User,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
        top_level: bool = False,
        available_offline: bool | None = None,
    ) -> ProjectPage:
        return self._projects.list_for_owner(
            owner.id,
            q=q,
            sort=sort,
            page=page,
            page_size=page_size,
            top_level=top_level,
            available_offline=available_offline,
        )

    def list_folders(
        self,
        owner: User,
        project_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> ProjectPage:
        """The folders directly inside one of hers."""
        self.get(owner, project_id)
        return self._projects.list_for_owner(
            owner.id, q=q, sort=sort, page=page, page_size=page_size, parent_id=project_id
        )

    def counts(self, owner: User, projects: Sequence[Project]) -> dict[int, ProjectCounts]:
        """What each tile shows, with how far along its checklist is. Never stored."""
        ids = [p.id for p in projects]
        steps = self._steps.counts(ids)
        return {
            project_id: replace(
                counts, steps_done=steps[project_id].done, steps_total=steps[project_id].total
            )
            for project_id, counts in self._projects.counts(owner.id, ids).items()
        }

    def path(self, owner: User, project: Project) -> Sequence[Project]:
        """The folders above this one, outermost first, for the breadcrumb."""
        above: builtins.list[Project] = []
        parent_id = project.parent_id
        while parent_id is not None:
            parent = self.get(owner, parent_id)
            above.append(parent)
            parent_id = parent.parent_id
        return above[::-1]

    def update(
        self,
        owner: User,
        project_id: int,
        *,
        name: str | None,
    ) -> Project:
        """Rename a project."""
        project = self.get(owner, project_id)
        if name is not None:
            project.name = name
        self._db.commit()
        return project

    def make_available_offline(self, owner: User, project_id: int) -> Project:
        """Remember on her account that every device should keep this project offline,
        with every PDF in it and in the folders inside it."""
        project = self.get(owner, project_id)
        if project.available_offline:
            raise AlreadyAvailableOfflineError(f"'{project.name}' is already available offline.")
        project.available_offline = True
        self._db.commit()
        return project

    def remove_download(self, owner: User, project_id: int) -> Project:
        """Stop keeping this project offline; each device deletes its copies when it next
        checks, except PDFs she chose on their own or that another chosen project holds."""
        project = self.get(owner, project_id)
        if not project.available_offline:
            raise NotAvailableOfflineError(f"'{project.name}' is not available offline.")
        project.available_offline = False
        self._db.commit()
        return project

    def move(self, owner: User, project_id: int, *, parent_id: int | None) -> Project:
        """Put a folder inside another of hers, or back at the top level (no parent)."""
        project = self.get(owner, project_id)
        if parent_id is not None:
            parent = self.get(owner, parent_id)
            if parent.id == project.id or project in self.path(owner, parent):
                raise ProjectMoveCycleError(
                    f"Project {project_id} cannot go inside itself or a folder within it."
                )
        project.parent_id = parent_id
        self._db.commit()
        return project

    def get(self, owner: User, project_id: int) -> Project:
        project = self._projects.get_for_owner(owner.id, project_id)
        if project is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")
        return project

    # --- Filing patterns under projects -------------------------------------------

    def file_pattern(
        self, owner: User, project_id: int, pattern_id: int, *, size: str | None
    ) -> ProjectPattern:
        """File one of her patterns under one of her projects, at the size she cut."""
        self.get(owner, project_id)
        self._require_pattern(owner, pattern_id)
        if self._projects.is_filed(project_id, pattern_id):
            raise PatternAlreadyInProjectError(
                f"Pattern {pattern_id} is already in project {project_id}."
            )
        existing = self._projects.get_any_filing(project_id, pattern_id)
        if existing is not None:
            # Refiling restores the original size, materials, and notes exactly.
            existing.active = True
            filed = existing
        else:
            project = self.get(owner, project_id)
            filed = self._projects.file(
                ProjectPattern(
                    project_id=project_id,
                    pattern_id=pattern_id,
                    size=size,
                    material_notes=project.legacy_fabric_pending or "",
                )
            )
            # One-time conversion for a previously empty legacy project.
            project.legacy_fabric_pending = None
        self._db.commit()
        return filed

    def get_filed(self, owner: User, project_id: int, pattern_id: int) -> ProjectPattern:
        self.get(owner, project_id)
        filed = self._projects.get_filed(owner.id, project_id, pattern_id)
        if filed is None:
            raise PatternNotInProjectError(f"Pattern {pattern_id} is not in project {project_id}.")
        return filed

    def update_size(
        self, owner: User, project_id: int, pattern_id: int, *, size: str | None
    ) -> ProjectPattern:
        """Change, add or clear the size she is cutting of a pattern in this project."""
        filed = self.get_filed(owner, project_id, pattern_id)
        filed.size = size
        self._db.commit()
        return filed

    def unfile_pattern(self, owner: User, project_id: int, pattern_id: int) -> None:
        """Take a pattern out of a project. The pattern itself is untouched.

        Its project-origin notes remain with the PDF and are visible across projects.
        Its size and materials stay attached to this inactive filing.
        """
        self._projects.unfile(self.get_filed(owner, project_id, pattern_id))
        self._db.commit()

    def update_materials(
        self,
        owner: User,
        project_id: int,
        pattern_id: int,
        *,
        material_notes: str,
        materials: builtins.list[tuple[str, str | None, str | None]],
    ) -> ProjectPattern:
        """Atomically replace a pattern's materials while retaining its size."""
        filed = self.get_filed(owner, project_id, pattern_id)
        filed.material_notes = material_notes
        filed.materials.clear()
        for index, (name, quantity, unit) in enumerate(materials):
            filed.materials.append(
                ProjectMaterial(name=name, quantity=quantity, unit=unit, position=index)
            )
        self._db.commit()
        return filed

    # --- Deleting a folder (backlog item 11) -----------------------------------------

    def delete(self, owner: User, project_id: int) -> DeleteResult:
        """Move a folder and every folder inside it to Recently Deleted.

        Its patterns are never deleted with it: each one stays in her library, with
        its clips, notes and drawings, and in any other project it is filed under.
        The links to the deleted folders are kept, so restoring a folder puts its
        patterns back in it.
        """
        project = self.get(owner, project_id)
        inside = self._projects.inside(owner.id, project.id, deleted_at=None)
        going = [project, *inside]
        kept = [p.title for p in self._projects.patterns_in(owner.id, [p.id for p in going])]
        now = utc_now()
        for folder in going:
            folder.deleted_at = now
        self._db.commit()
        return DeleteResult(project=project, folders=len(inside), kept=kept)

    def list_deleted(
        self, owner: User, *, sort: ProjectSort, page: int, page_size: int
    ) -> ProjectPage:
        """The folders she deleted in the last 30 days, without those inside them."""
        return self._projects.list_for_owner(
            owner.id,
            q=None,
            sort=sort,
            page=page,
            page_size=page_size,
            deleted_after=_cutoff(utc_now()),
        )

    def restore(self, owner: User, project_id: int) -> Project:
        """Bring a deleted folder back, with the folders that were deleted with it.

        If the folder it was in is still deleted, it comes back at the top level.
        Its patterns never left her library, so they show in it again at once (a
        pattern she has since moved to Recently Deleted herself shows once restored).
        """
        if self._projects.get_for_owner(owner.id, project_id) is not None:
            raise ProjectNotDeletedError(
                f"Project {project_id} is in your projects, not in Recently Deleted."
            )
        project = self._projects.get_deleted_for_owner(
            owner.id, project_id, cutoff=_cutoff(utc_now())
        )
        if project is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")
        went_with_it = self._projects.inside(owner.id, project.id, deleted_at=project.deleted_at)
        if project.parent_id is not None and (
            self._projects.get_for_owner(owner.id, project.parent_id) is None
        ):
            project.parent_id = None
        for folder in [project, *went_with_it]:
            folder.deleted_at = None
        self._db.commit()
        return project

    def remove_expired(self, *, now: datetime | None = None) -> int:
        """The daily clean-up: remove every user's folders whose 30 days are up.

        The patterns and their PDF notes survive; the folder's material planning
        data is deleted with its expired associations. Returns how many were removed.
        """
        removed = self._projects.delete_expired(cutoff=_cutoff(now or utc_now()))
        self._db.commit()
        return removed

    def move_pattern(
        self, owner: User, project_id: int, pattern_id: int, *, to_project_id: int
    ) -> ProjectPattern:
        """Move a pattern from one of her projects to another, keeping its size.

        As when it is taken out, the old project's notes on it stay with that project.
        """
        filed = self.get_filed(owner, project_id, pattern_id)
        self.get(owner, to_project_id)
        if self._projects.is_filed(to_project_id, pattern_id):
            raise PatternAlreadyInProjectError(
                f"Pattern {pattern_id} is already in project {to_project_id}."
            )
        destination = self._projects.get_any_filing(to_project_id, pattern_id)
        if destination is not None:
            destination.active = True
            moved = destination
        else:
            target = self.get(owner, to_project_id)
            moved = self._projects.file(
                ProjectPattern(
                    project_id=to_project_id,
                    pattern_id=pattern_id,
                    size=filed.size,
                    material_notes=target.legacy_fabric_pending or "",
                )
            )
            target.legacy_fabric_pending = None
        self._projects.unfile(filed)
        self._db.commit()
        return moved

    def list_patterns(
        self,
        owner: User,
        project_id: int,
        *,
        q: str | None,
        sort: ProjectPatternSort,
        page: int,
        page_size: int,
    ) -> FiledPage:
        self.get(owner, project_id)
        return self._projects.list_patterns_in_project(
            owner.id, project_id, q=q, sort=sort, page=page, page_size=page_size
        )

    # --- Seen from one pattern (the pattern page) ----------------------------------

    def create_for_pattern(
        self,
        owner: User,
        pattern_id: int,
        *,
        name: str,
        size: str | None,
    ) -> ProjectPattern:
        """Start a project from the pattern page: a new project holding this pattern."""
        self._require_pattern(owner, pattern_id)
        project = self._projects.add(Project(owner_id=owner.id, name=name))
        add_starter_steps(self._steps, project.id)
        filed = self._projects.file(
            ProjectPattern(project_id=project.id, pattern_id=pattern_id, size=size)
        )
        self._db.commit()
        return filed

    def list_for_pattern(
        self,
        owner: User,
        pattern_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> FiledPage:
        self._require_pattern(owner, pattern_id)
        return self._projects.list_projects_for_pattern(
            owner.id, pattern_id, q=q, sort=sort, page=page, page_size=page_size
        )

    def get_for_pattern(self, owner: User, pattern_id: int, project_id: int) -> ProjectPattern:
        """A project of hers that this pattern is not filed under is not found here."""
        self._require_pattern(owner, pattern_id)
        filed = self._projects.get_filed(owner.id, project_id, pattern_id)
        if filed is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")
        return filed
