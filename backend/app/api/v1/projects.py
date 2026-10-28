from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, ProjectServiceDep
from app.models.project import ProjectPatternSort, ProjectSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.project import (
    FiledPatternRead,
    PatternFile,
    PatternProjectCreate,
    PatternProjectRead,
    ProjectCreate,
    ProjectRead,
)

PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]

router = APIRouter(
    prefix="/projects",
    tags=["projects"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such project or pattern in her library"},
    },
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "No name, or a field too long"}},
)
def create_project(
    project: ProjectCreate, response: Response, user: CurrentUser, service: ProjectServiceDep
) -> ProjectRead:
    """Start a project. File patterns under it with `POST /projects/{id}/patterns`."""
    created = service.create(user, name=project.name, fabric=project.fabric)
    response.headers["Location"] = f"/api/v1/projects/{created.id}"
    return ProjectRead.model_validate(created)


@router.get("")
def list_projects(
    user: CurrentUser,
    service: ProjectServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search name and fabric.")] = None,
    sort: ProjectSort = ProjectSort.CREATED_AT,
    page: PageNumber = 1,
    page_size: PageSize = 25,
) -> Page[ProjectRead]:
    """All her projects, oldest first by default."""
    result = service.list(user, q=q, sort=sort, page=page, page_size=page_size)
    return Page[ProjectRead](
        items=[ProjectRead.model_validate(p) for p in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{project_id}")
def read_project(project_id: int, user: CurrentUser, service: ProjectServiceDep) -> ProjectRead:
    return ProjectRead.model_validate(service.get(user, project_id))


@router.post(
    "/{project_id}/patterns",
    status_code=status.HTTP_201_CREATED,
    responses={
        409: {"model": ErrorResponse, "description": "The pattern is already in this project"},
        422: {"model": ErrorResponse, "description": "No pattern, or a size too long"},
    },
)
def file_pattern(
    project_id: int,
    body: PatternFile,
    response: Response,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> FiledPatternRead:
    """File one of her patterns under this project, at the size she cut it."""
    filed = service.file_pattern(user, project_id, body.pattern_id, size=body.size)
    response.headers["Location"] = f"/api/v1/projects/{project_id}/patterns/{filed.pattern_id}"
    return FiledPatternRead.from_filed(filed)


@router.get("/{project_id}/patterns")
def list_filed_patterns(
    project_id: int,
    user: CurrentUser,
    service: ProjectServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search title and size.")] = None,
    sort: ProjectPatternSort = ProjectPatternSort.CREATED_AT,
    page: PageNumber = 1,
    page_size: PageSize = 25,
) -> Page[FiledPatternRead]:
    """The patterns in this project, in the order they were filed by default.

    Patterns in Recently Deleted are left out until they are restored.
    """
    result = service.list_patterns(user, project_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[FiledPatternRead](
        items=[FiledPatternRead.from_filed(f) for f in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{project_id}/patterns/{pattern_id}")
def read_filed_pattern(
    project_id: int, pattern_id: int, user: CurrentUser, service: ProjectServiceDep
) -> FiledPatternRead:
    return FiledPatternRead.from_filed(service.get_filed(user, project_id, pattern_id))


@router.delete("/{project_id}/patterns/{pattern_id}", status_code=status.HTTP_204_NO_CONTENT)
def unfile_pattern(
    project_id: int, pattern_id: int, user: CurrentUser, service: ProjectServiceDep
) -> Response:
    """Take a pattern out of this project. The pattern stays in her library.

    This project's notes on the pattern stop showing, and come back if it is filed again.
    """
    service.unfile_pattern(user, project_id, pattern_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


pattern_router = APIRouter(
    prefix="/patterns/{pattern_id}/projects",
    tags=["projects"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such pattern or project in her library"},
    },
)


@pattern_router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "No name, or a field too long"}},
)
def create_project_for_pattern(
    pattern_id: int,
    project: PatternProjectCreate,
    response: Response,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> PatternProjectRead:
    """Start a project holding this pattern: a name, this pattern's size and the fabric."""
    filed = service.create_for_pattern(
        user, pattern_id, name=project.name, size=project.size, fabric=project.fabric
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/projects/{filed.project_id}"
    return PatternProjectRead.from_filed(filed)


@pattern_router.get("")
def list_projects_for_pattern(
    pattern_id: int,
    user: CurrentUser,
    service: ProjectServiceDep,
    q: Annotated[
        str | None, Query(max_length=200, description="Search name, size and fabric.")
    ] = None,
    sort: ProjectSort = ProjectSort.CREATED_AT,
    page: PageNumber = 1,
    page_size: PageSize = 25,
) -> Page[PatternProjectRead]:
    """The projects this pattern is filed under, oldest first by default."""
    result = service.list_for_pattern(
        user, pattern_id, q=q, sort=sort, page=page, page_size=page_size
    )
    return Page[PatternProjectRead](
        items=[PatternProjectRead.from_filed(f) for f in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@pattern_router.get("/{project_id}")
def read_project_for_pattern(
    pattern_id: int, project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> PatternProjectRead:
    return PatternProjectRead.from_filed(service.get_for_pattern(user, pattern_id, project_id))
