from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import ChecklistServiceDep, CurrentUser
from app.models.checklist_step import ChecklistStepSort
from app.schemas.checklist import (
    ChecklistStepCreate,
    ChecklistStepMove,
    ChecklistStepRead,
    ChecklistStepUpdate,
)
from app.schemas.common import ErrorResponse, Page

router = APIRouter(
    prefix="/projects/{project_id}/checklist-steps",
    tags=["checklist"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such project or step of hers"},
    },
)


@router.get("")
def list_steps(
    project_id: int,
    user: CurrentUser,
    service: ChecklistServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search the steps.")] = None,
    sort: ChecklistStepSort = ChecklistStepSort.POSITION,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[ChecklistStepRead]:
    """The project's checklist, in her order by default."""
    result = service.list(user, project_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[ChecklistStepRead](
        items=[ChecklistStepRead.model_validate(s) for s in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "No text, or text too long"}},
)
def add_step(
    project_id: int,
    body: ChecklistStepCreate,
    response: Response,
    user: CurrentUser,
    service: ChecklistServiceDep,
) -> ChecklistStepRead:
    """Add a step at the end of the checklist, not done."""
    step = service.add(user, project_id, text=body.text)
    response.headers["Location"] = f"/api/v1/projects/{project_id}/checklist-steps/{step.id}"
    return ChecklistStepRead.model_validate(step)


@router.get("/{step_id}")
def read_step(
    project_id: int, step_id: int, user: CurrentUser, service: ChecklistServiceDep
) -> ChecklistStepRead:
    return ChecklistStepRead.model_validate(service.get(user, project_id, step_id))


@router.patch(
    "/{step_id}",
    responses={422: {"model": ErrorResponse, "description": "No text, or text too long"}},
)
def rename_step(
    project_id: int,
    step_id: int,
    body: ChecklistStepUpdate,
    user: CurrentUser,
    service: ChecklistServiceDep,
) -> ChecklistStepRead:
    """Change what a step says."""
    return ChecklistStepRead.model_validate(
        service.rename(user, project_id, step_id, text=body.text)
    )


@router.post(
    "/{step_id}/complete",
    responses={409: {"model": ErrorResponse, "description": "Already done (`step_already_done`)"}},
)
def complete_step(
    project_id: int, step_id: int, user: CurrentUser, service: ChecklistServiceDep
) -> ChecklistStepRead:
    """Tick a step."""
    return ChecklistStepRead.model_validate(service.complete(user, project_id, step_id))


@router.post(
    "/{step_id}/reopen",
    responses={409: {"model": ErrorResponse, "description": "Not done (`step_not_done`)"}},
)
def reopen_step(
    project_id: int, step_id: int, user: CurrentUser, service: ChecklistServiceDep
) -> ChecklistStepRead:
    """Untick a step."""
    return ChecklistStepRead.model_validate(service.reopen(user, project_id, step_id))


@router.post("/{step_id}/move")
def move_step(
    project_id: int,
    step_id: int,
    body: ChecklistStepMove,
    user: CurrentUser,
    service: ChecklistServiceDep,
) -> ChecklistStepRead:
    """Put a step somewhere else in the list; the others close up around it."""
    return ChecklistStepRead.model_validate(
        service.move(user, project_id, step_id, position=body.position)
    )


@router.delete("/{step_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_step(
    project_id: int, step_id: int, user: CurrentUser, service: ChecklistServiceDep
) -> Response:
    """Take a step off the checklist."""
    service.remove(user, project_id, step_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
