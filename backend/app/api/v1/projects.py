from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, ProjectServiceDep
from app.models.project import ProjectSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.project import ProjectCreate, ProjectRead

router = APIRouter(
    prefix="/patterns/{pattern_id}/projects",
    tags=["projects"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such pattern or project in her library"},
    },
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "No name, or a field too long"}},
)
def create_project(
    pattern_id: int,
    project: ProjectCreate,
    response: Response,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> ProjectRead:
    """Record one time she makes this pattern: a name, the size and the fabric."""
    created = service.create(
        user, pattern_id, name=project.name, size=project.size, fabric=project.fabric
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/projects/{created.id}"
    return ProjectRead.model_validate(created)


@router.get("")
def list_projects(
    pattern_id: int,
    user: CurrentUser,
    service: ProjectServiceDep,
    q: Annotated[
        str | None, Query(max_length=200, description="Search name, size and fabric.")
    ] = None,
    sort: ProjectSort = ProjectSort.CREATED_AT,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[ProjectRead]:
    """This pattern's projects, oldest first by default. Never another pattern's."""
    result = service.list(user, pattern_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[ProjectRead](
        items=[ProjectRead.model_validate(p) for p in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{project_id}")
def read_project(
    pattern_id: int, project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectRead:
    return ProjectRead.model_validate(service.get(user, pattern_id, project_id))
