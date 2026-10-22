"""Project rules: a project is one time she makes one of her own patterns, and
only she can see it.

No HTTP here.
"""

from sqlalchemy.orm import Session

from app.core.errors import PatternNotFoundError, ProjectNotFoundError
from app.models.project import Project, ProjectSort
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectPage, ProjectRepository


class ProjectService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._projects = ProjectRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern, or one in Recently Deleted, is reported as not found."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def create(
        self,
        owner: User,
        pattern_id: int,
        *,
        name: str,
        size: str | None,
        fabric: str | None,
    ) -> Project:
        """Any number of projects per pattern, even with the same name (AT-7.2)."""
        self._require_pattern(owner, pattern_id)
        project = self._projects.add(
            Project(pattern_id=pattern_id, name=name, size=size, fabric=fabric)
        )
        self._db.commit()
        return project

    def list(
        self,
        owner: User,
        pattern_id: int,
        *,
        q: str | None,
        sort: ProjectSort,
        page: int,
        page_size: int,
    ) -> ProjectPage:
        self._require_pattern(owner, pattern_id)
        return self._projects.list_for_owner(
            owner.id, pattern_id, q=q, sort=sort, page=page, page_size=page_size
        )

    def get(self, owner: User, pattern_id: int, project_id: int) -> Project:
        self._require_pattern(owner, pattern_id)
        project = self._projects.get_for_owner(owner.id, pattern_id, project_id)
        if project is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")
        return project
