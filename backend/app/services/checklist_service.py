"""Checklist rules: every project has its own list of steps she ticks off as she
goes. Steps can be added, renamed, reordered, ticked, unticked and removed. A
project in Recently Deleted keeps its steps, hidden until it is restored.

No HTTP here.
"""

from sqlalchemy.orm import Session

from app.core.errors import (
    ChecklistStepNotFoundError,
    ProjectNotFoundError,
    StepAlreadyDoneError,
    StepNotDoneError,
)
from app.models.checklist_step import ChecklistStep, ChecklistStepSort
from app.models.types import utc_now
from app.models.user import User
from app.repositories.checklist_repository import ChecklistRepository, StepPage
from app.repositories.project_repository import ProjectRepository

# What a new project starts with. A guess for the product owner to correct
# (DECISIONS.md, follow-up 46); she can change them in each project.
STARTER_STEPS: tuple[str, ...] = (
    "Wash and dry the fabric",
    "Print and tape the pattern",
    "Trace or cut my size",
    "Make a test version",
    "Adjust the fit",
    "Cut the fabric",
    "Sew",
    "Finish seams and hem",
    "Press",
)


def add_starter_steps(steps: ChecklistRepository, project_id: int) -> None:
    """Give a brand-new project the starter steps, none of them done. Does not commit."""
    for position, text in enumerate(STARTER_STEPS, start=1):
        steps.add(ChecklistStep(project_id=project_id, text=text, position=position))


class ChecklistService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._steps = ChecklistRepository(db)
        self._projects = ProjectRepository(db)

    def _require_project(self, owner: User, project_id: int) -> None:
        """Someone else's project, or one in Recently Deleted, is reported as not found."""
        if self._projects.get_for_owner(owner.id, project_id) is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")

    def get(self, owner: User, project_id: int, step_id: int) -> ChecklistStep:
        self._require_project(owner, project_id)
        step = self._steps.get(project_id, step_id)
        if step is None:
            raise ChecklistStepNotFoundError(f"Step {step_id} does not exist.")
        return step

    def list(
        self,
        owner: User,
        project_id: int,
        *,
        q: str | None,
        sort: ChecklistStepSort,
        page: int,
        page_size: int,
    ) -> StepPage:
        self._require_project(owner, project_id)
        return self._steps.list(project_id, q=q, sort=sort, page=page, page_size=page_size)

    def add(self, owner: User, project_id: int, *, text: str) -> ChecklistStep:
        """A new step goes at the end of the list, not done."""
        self._require_project(owner, project_id)
        position = self._steps.last_position(project_id) + 1
        step = self._steps.add(ChecklistStep(project_id=project_id, text=text, position=position))
        self._db.commit()
        return step

    def rename(self, owner: User, project_id: int, step_id: int, *, text: str) -> ChecklistStep:
        step = self.get(owner, project_id, step_id)
        step.text = text
        self._db.commit()
        return step

    def complete(self, owner: User, project_id: int, step_id: int) -> ChecklistStep:
        """Tick a step. Ticking one that is already ticked is refused, so the time
        it was first ticked is never overwritten."""
        step = self.get(owner, project_id, step_id)
        if step.done:
            raise StepAlreadyDoneError(f"'{step.text}' is already done.")
        step.done_at = utc_now()
        self._db.commit()
        return step

    def reopen(self, owner: User, project_id: int, step_id: int) -> ChecklistStep:
        """Untick a step, for one ticked by mistake or that needs doing again."""
        step = self.get(owner, project_id, step_id)
        if not step.done:
            raise StepNotDoneError(f"'{step.text}' is not done.")
        step.done_at = None
        self._db.commit()
        return step

    def move(self, owner: User, project_id: int, step_id: int, *, position: int) -> ChecklistStep:
        """Put a step at a 1-based position; the others close up around it. A position
        past the end puts it last."""
        step = self.get(owner, project_id, step_id)
        others = [s for s in self._steps.in_order(project_id) if s.id != step.id]
        index = min(position, len(others) + 1) - 1
        others.insert(index, step)
        for number, each in enumerate(others, start=1):
            each.position = number
        self._db.commit()
        return step

    def remove(self, owner: User, project_id: int, step_id: int) -> None:
        """Take a step off the list. The row stays (soft delete); the others close up."""
        step = self.get(owner, project_id, step_id)
        step.removed_at = utc_now()
        self._db.flush()
        for number, each in enumerate(self._steps.in_order(project_id), start=1):
            each.position = number
        self._db.commit()
