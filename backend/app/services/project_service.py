"""Project rules: a project is something she is making from one or more of her own
patterns, and only she can see it. A pattern can be filed under any number of
her projects, once each.

No HTTP here.
"""

from sqlalchemy.orm import Session

from app.core.errors import (
    PatternAlreadyInProjectError,
    PatternNotFoundError,
    PatternNotInProjectError,
    ProjectNotFoundError,
)
from app.models.project import Project, ProjectPattern, ProjectPatternSort, ProjectSort
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import FiledPage, ProjectPage, ProjectRepository


class ProjectService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._projects = ProjectRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern, or one in Recently Deleted, is reported as not found."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    # --- Projects ------------------------------------------------------------------

    def create(self, owner: User, *, name: str, fabric: str | None) -> Project:
        """Any number of projects, even with the same name (AT-7.2)."""
        project = self._projects.add(Project(owner_id=owner.id, name=name, fabric=fabric))
        self._db.commit()
        return project

    def list(
        self, owner: User, *, q: str | None, sort: ProjectSort, page: int, page_size: int
    ) -> ProjectPage:
        return self._projects.list_for_owner(
            owner.id, q=q, sort=sort, page=page, page_size=page_size
        )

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
        filed = self._projects.file(
            ProjectPattern(project_id=project_id, pattern_id=pattern_id, size=size)
        )
        self._db.commit()
        return filed

    def get_filed(self, owner: User, project_id: int, pattern_id: int) -> ProjectPattern:
        self.get(owner, project_id)
        filed = self._projects.get_filed(owner.id, project_id, pattern_id)
        if filed is None:
            raise PatternNotInProjectError(f"Pattern {pattern_id} is not in project {project_id}.")
        return filed

    def unfile_pattern(self, owner: User, project_id: int, pattern_id: int) -> None:
        """Take a pattern out of a project. The pattern itself is untouched.

        That project's notes on the pattern are kept but stop showing, and come back
        if the pattern is filed under the project again.
        """
        self._projects.unfile(self.get_filed(owner, project_id, pattern_id))
        self._db.commit()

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
        fabric: str | None,
    ) -> ProjectPattern:
        """Start a project from the pattern page: a new project holding this pattern."""
        self._require_pattern(owner, pattern_id)
        project = self._projects.add(Project(owner_id=owner.id, name=name, fabric=fabric))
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
