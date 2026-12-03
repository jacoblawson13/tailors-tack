"""Data access for the steps on a project's checklist.

No business rules here. Callers check that the project is hers first; every
read still takes the project id, and removed steps are never returned.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from app.models.checklist_step import ChecklistStep, ChecklistStepSort


@dataclass(frozen=True)
class StepPage:
    items: list[ChecklistStep]
    total: int


@dataclass(frozen=True)
class StepCounts:
    """How far along a project is. Counted on every read, never stored."""

    done: int = 0
    total: int = 0


def _order(sort: ChecklistStepSort) -> list[ColumnElement[Any]]:
    # `id` breaks ties so page boundaries are stable.
    match sort:
        case ChecklistStepSort.POSITION:
            return [ChecklistStep.position.asc(), ChecklistStep.id.asc()]
        case ChecklistStepSort.POSITION_DESC:
            return [ChecklistStep.position.desc(), ChecklistStep.id.desc()]
        case ChecklistStepSort.CREATED_AT:
            return [ChecklistStep.created_at.asc(), ChecklistStep.id.asc()]
        case ChecklistStepSort.CREATED_AT_DESC:
            return [ChecklistStep.created_at.desc(), ChecklistStep.id.desc()]


def _current(project_id: int) -> list[ColumnElement[bool]]:
    return [ChecklistStep.project_id == project_id, ChecklistStep.removed_at.is_(None)]


class ChecklistRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, step: ChecklistStep) -> ChecklistStep:
        self._db.add(step)
        self._db.flush()
        return step

    def get(self, project_id: int, step_id: int) -> ChecklistStep | None:
        statement = select(ChecklistStep).where(ChecklistStep.id == step_id, *_current(project_id))
        return self._db.scalars(statement).one_or_none()

    def in_order(self, project_id: int) -> list[ChecklistStep]:
        """Every current step of the project, in checklist order."""
        statement = (
            select(ChecklistStep)
            .where(*_current(project_id))
            .order_by(*_order(ChecklistStepSort.POSITION))
        )
        return list(self._db.scalars(statement))

    def last_position(self, project_id: int) -> int:
        """0 when the checklist is empty."""
        statement = select(func.max(ChecklistStep.position)).where(*_current(project_id))
        return self._db.scalar(statement) or 0

    def list(
        self,
        project_id: int,
        *,
        q: str | None,
        sort: ChecklistStepSort,
        page: int,
        page_size: int,
    ) -> StepPage:
        filters = _current(project_id)
        if q:
            filters.append(func.lower(ChecklistStep.text).contains(q.lower(), autoescape=True))
        base = select(ChecklistStep).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order(sort)).limit(page_size).offset((page - 1) * page_size)
        return StepPage(items=list(self._db.scalars(statement)), total=total)

    def counts(self, project_ids: Sequence[int]) -> dict[int, StepCounts]:
        """Done and total current steps for each project; projects with none get zeros."""
        if not project_ids:
            return {}
        rows = self._db.execute(
            select(
                ChecklistStep.project_id,
                func.count(ChecklistStep.done_at),
                func.count(),
            )
            .where(ChecklistStep.project_id.in_(project_ids), ChecklistStep.removed_at.is_(None))
            .group_by(ChecklistStep.project_id)
        )
        found = {project_id: StepCounts(done=done, total=total) for project_id, done, total in rows}
        return {project_id: found.get(project_id, StepCounts()) for project_id in project_ids}
