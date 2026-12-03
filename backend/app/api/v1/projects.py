from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, ProjectServiceDep
from app.models.project import Project, ProjectPatternSort, ProjectSort
from app.models.user import User
from app.schemas.common import ErrorResponse, Page
from app.schemas.project import (
    FiledMaterialsUpdate,
    FiledPatternMove,
    FiledPatternRead,
    FiledPatternUpdate,
    PatternFile,
    PatternProjectCreate,
    PatternProjectRead,
    ProjectCreate,
    ProjectCrumb,
    ProjectDeleteRead,
    ProjectDetailRead,
    ProjectMove,
    ProjectRead,
    ProjectUpdate,
)
from app.services.project_service import ProjectService

PageNumber = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def _reads(service: ProjectService, user: User, projects: list[Project]) -> list[ProjectRead]:
    counts = service.counts(user, projects)
    return [
        ProjectRead.from_project(
            p,
            pattern_count=counts[p.id].patterns,
            folder_count=counts[p.id].folders,
            steps_done=counts[p.id].steps_done,
            steps_total=counts[p.id].steps_total,
        )
        for p in projects
    ]


def _detail(service: ProjectService, user: User, project: Project) -> ProjectDetailRead:
    counts = service.counts(user, [project])[project.id]
    return ProjectDetailRead(
        **ProjectRead.from_project(
            project,
            pattern_count=counts.patterns,
            folder_count=counts.folders,
            steps_done=counts.steps_done,
            steps_total=counts.steps_total,
        ).model_dump(),
        path=[ProjectCrumb.model_validate(p) for p in service.path(user, project)],
    )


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
    """Start a project, inside one of her folders if `parent_id` is given.

    File patterns under it with `POST /projects/{id}/patterns`.
    """
    created = service.create(user, name=project.name, parent_id=project.parent_id)
    response.headers["Location"] = f"/api/v1/projects/{created.id}"
    return _reads(service, user, [created])[0]


SearchProjects = Annotated[str | None, Query(max_length=200, description="Search project names.")]


@router.get("")
def list_projects(
    user: CurrentUser,
    service: ProjectServiceDep,
    q: SearchProjects = None,
    sort: ProjectSort = ProjectSort.CREATED_AT,
    page: PageNumber = 1,
    page_size: PageSize = 25,
    top_level: Annotated[
        bool, Query(description="Only projects that are not inside another folder.")
    ] = False,
    deleted: Annotated[
        bool,
        Query(
            description="Her Recently Deleted instead: each folder she deleted in the last "
            "30 days, without the folders that went with it. `q`, `top_level` and "
            "`available_offline` are ignored."
        ),
    ] = False,
    available_offline: Annotated[
        bool | None,
        Query(
            description="Only projects she did (true) or did not (false) make available offline."
        ),
    ] = None,
) -> Page[ProjectRead]:
    """All her projects, oldest first by default, wherever they are filed."""
    if deleted:
        result = service.list_deleted(user, sort=sort, page=page, page_size=page_size)
    else:
        result = service.list(
            user,
            q=q,
            sort=sort,
            page=page,
            page_size=page_size,
            top_level=top_level,
            available_offline=available_offline,
        )
    return Page[ProjectRead](
        items=_reads(service, user, result.items),
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{project_id}")
def read_project(
    project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """One project, with the folders above it for the breadcrumb."""
    return _detail(service, user, service.get(user, project_id))


@router.post(
    "/{project_id}/make-available-offline",
    responses={
        409: {
            "model": ErrorResponse,
            "description": "It is already available offline (`already_available_offline`)",
        }
    },
)
def make_project_available_offline(
    project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """Keep this project, and every PDF in it and its folders, on every device she signs
    in on (Sprint 4 item 7)."""
    return _detail(service, user, service.make_available_offline(user, project_id))


@router.post(
    "/{project_id}/remove-download",
    responses={
        409: {
            "model": ErrorResponse,
            "description": "It is not available offline (`not_available_offline`)",
        }
    },
)
def remove_project_download(
    project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """Stop keeping this project offline. Each device deletes its copies when it next checks."""
    return _detail(service, user, service.remove_download(user, project_id))


@router.patch(
    "/{project_id}",
    responses={422: {"model": ErrorResponse, "description": "A blank name, or a field too long"}},
)
def update_project(
    project_id: int, body: ProjectUpdate, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """Rename a project."""
    updated = service.update(
        user,
        project_id,
        name=body.name,
    )
    return _detail(service, user, updated)


@router.post(
    "/{project_id}/move",
    responses={
        409: {
            "model": ErrorResponse,
            "description": "The folder would go inside itself or a folder within it",
        }
    },
)
def move_project(
    project_id: int, body: ProjectMove, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """Put a project inside another of her folders, or at the top level."""
    return _detail(service, user, service.move(user, project_id, parent_id=body.parent_id))


@router.post("/{project_id}/delete")
def delete_project(
    project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDeleteRead:
    """Move a folder, and the folders inside it, to Recently Deleted for 30 days.

    Its patterns are not deleted: they stay in her library, and in any other
    project they are in. The answer lists them.
    """
    result = service.delete(user, project_id)
    return ProjectDeleteRead(
        project_id=result.project.id,
        folder_count=result.folders,
        kept_patterns=result.kept,
    )


@router.post(
    "/{project_id}/restore",
    responses={
        409: {"model": ErrorResponse, "description": "The project is not in Recently Deleted"}
    },
)
def restore_project(
    project_id: int, user: CurrentUser, service: ProjectServiceDep
) -> ProjectDetailRead:
    """Bring a folder back from Recently Deleted, with the folders deleted with it."""
    return _detail(service, user, service.restore(user, project_id))


@router.get("/{project_id}/projects")
def list_folders(
    project_id: int,
    user: CurrentUser,
    service: ProjectServiceDep,
    q: SearchProjects = None,
    sort: ProjectSort = ProjectSort.NAME,
    page: PageNumber = 1,
    page_size: PageSize = 25,
) -> Page[ProjectRead]:
    """The folders directly inside this one, by name by default."""
    result = service.list_folders(user, project_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[ProjectRead](
        items=_reads(service, user, result.items),
        total=result.total,
        page=page,
        page_size=page_size,
    )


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


@router.patch(
    "/{project_id}/patterns/{pattern_id}",
    responses={422: {"model": ErrorResponse, "description": "A size too long"}},
)
def update_filed_pattern(
    project_id: int,
    pattern_id: int,
    body: FiledPatternUpdate,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> FiledPatternRead:
    """Change the size she is cutting of this pattern in this project, or clear it."""
    filed = service.update_size(user, project_id, pattern_id, size=body.size)
    return FiledPatternRead.from_filed(filed)


@router.put("/{project_id}/patterns/{pattern_id}/materials")
def replace_filed_materials(
    project_id: int,
    pattern_id: int,
    body: FiledMaterialsUpdate,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> FiledPatternRead:
    """Replace the ordered materials and notes for this PDF in this project."""
    filed = service.update_materials(
        user,
        project_id,
        pattern_id,
        material_notes=body.material_notes,
        materials=[(m.name, m.quantity, m.unit) for m in body.materials],
    )
    return FiledPatternRead.from_filed(filed)


@router.post(
    "/{project_id}/patterns/{pattern_id}/move",
    responses={
        409: {"model": ErrorResponse, "description": "The pattern is already in that project"}
    },
)
def move_filed_pattern(
    project_id: int,
    pattern_id: int,
    body: FiledPatternMove,
    user: CurrentUser,
    service: ProjectServiceDep,
) -> FiledPatternRead:
    """Move a pattern from this project to another, keeping its size there."""
    moved = service.move_pattern(user, project_id, pattern_id, to_project_id=body.project_id)
    return FiledPatternRead.from_filed(moved)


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
    """Start a project holding this pattern, with an independent size."""
    filed = service.create_for_pattern(user, pattern_id, name=project.name, size=project.size)
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/projects/{filed.project_id}"
    return PatternProjectRead.from_filed(filed)


@pattern_router.get("")
def list_projects_for_pattern(
    pattern_id: int,
    user: CurrentUser,
    service: ProjectServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search name and size.")] = None,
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
