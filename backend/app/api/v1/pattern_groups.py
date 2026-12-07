"""Pattern folders (Sprint 5 feature 1): "Fall Dress" holding its pattern, instructions
and projector file. In the code a folder is a `PatternGroup`."""

from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, PatternGroupServiceDep
from app.repositories.pattern_group_repository import PatternGroupSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.pattern_group import (
    PatternGroupCreate,
    PatternGroupDeleteRead,
    PatternGroupFilesAdd,
    PatternGroupRead,
    PatternGroupUpdate,
    ProjectGroupFile,
)
from app.schemas.project import FiledPatternRead

router = APIRouter(
    prefix="/pattern-groups",
    tags=["pattern folders"],
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)
project_router = APIRouter(
    prefix="/projects/{project_id}/pattern-groups",
    tags=["pattern folders"],
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)

_NOT_FOUND = {"model": ErrorResponse, "description": "No such pattern folder in her library"}
_DUPLICATE = {
    "model": ErrorResponse,
    "description": "She already has a pattern folder with this name (`duplicate_group_name`)",
}


@router.get("")
def list_pattern_groups(
    user: CurrentUser,
    service: PatternGroupServiceDep,
    q: Annotated[
        str | None,
        Query(
            max_length=200, description="Search folder names and their files' titles and designers."
        ),
    ] = None,
    sort: PatternGroupSort = PatternGroupSort.NAME,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[PatternGroupRead]:
    """Her pattern folders with at least one file in her library. A to Z by default."""
    result = service.list(user, q=q, sort=sort, page=page, page_size=page_size)
    return Page[PatternGroupRead](
        items=[PatternGroupRead.from_summary(s) for s in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"model": ErrorResponse, "description": "A file is not in her library"},
        409: _DUPLICATE,
    },
)
def create_pattern_group(
    body: PatternGroupCreate, response: Response, user: CurrentUser, service: PatternGroupServiceDep
) -> PatternGroupRead:
    """Group files she already has into a new pattern folder."""
    summary = service.create(user, name=body.name, pattern_ids=body.pattern_ids)
    response.headers["Location"] = f"/api/v1/pattern-groups/{summary.group.id}"
    return PatternGroupRead.from_summary(summary)


@router.get("/{group_id}", responses={404: _NOT_FOUND})
def read_pattern_group(
    group_id: int, user: CurrentUser, service: PatternGroupServiceDep
) -> PatternGroupRead:
    return PatternGroupRead.from_summary(service.get(user, group_id))


@router.patch("/{group_id}", responses={404: _NOT_FOUND, 409: _DUPLICATE})
def rename_pattern_group(
    group_id: int, body: PatternGroupUpdate, user: CurrentUser, service: PatternGroupServiceDep
) -> PatternGroupRead:
    return PatternGroupRead.from_summary(service.rename(user, group_id, name=body.name))


@router.post(
    "/{group_id}/files",
    responses={
        404: {
            "model": ErrorResponse,
            "description": "No such folder, or a file is not in her library",
        }
    },
)
def add_files_to_pattern_group(
    group_id: int, body: PatternGroupFilesAdd, user: CurrentUser, service: PatternGroupServiceDep
) -> PatternGroupRead:
    """Move files into this folder. A file already in another folder leaves that one."""
    return PatternGroupRead.from_summary(service.add_files(user, group_id, body.pattern_ids))


@router.delete(
    "/{group_id}/files/{pattern_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        404: {"model": ErrorResponse, "description": "No such folder, or the file is not in it"}
    },
)
def remove_file_from_pattern_group(
    group_id: int, pattern_id: int, user: CurrentUser, service: PatternGroupServiceDep
) -> None:
    """Take a file out of the folder. The file stays in her library and its projects."""
    service.remove_file(user, group_id, pattern_id)


@router.post(
    "/{group_id}/ungroup", status_code=status.HTTP_204_NO_CONTENT, responses={404: _NOT_FOUND}
)
def ungroup_pattern_group(
    group_id: int, user: CurrentUser, service: PatternGroupServiceDep
) -> None:
    """Remove the folder. Every file in it stays in her library, on its own."""
    service.ungroup(user, group_id)


@router.post("/{group_id}/delete", responses={404: _NOT_FOUND})
def delete_pattern_group(
    group_id: int, user: CurrentUser, service: PatternGroupServiceDep
) -> PatternGroupDeleteRead:
    """Move every file in the folder to Recently Deleted, for 30 days."""
    return PatternGroupDeleteRead(group_id=group_id, deleted_titles=service.delete(user, group_id))


@project_router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"model": ErrorResponse, "description": "No such project or pattern folder"},
        409: {
            "model": ErrorResponse,
            "description": "Every file in it is already in the project "
            "(`group_already_in_project`)",
        },
    },
)
def file_pattern_group(
    project_id: int,
    body: ProjectGroupFile,
    response: Response,
    user: CurrentUser,
    service: PatternGroupServiceDep,
) -> list[FiledPatternRead]:
    """Add a pattern folder to a project: each of its files not already there is filed."""
    filed = service.file_into_project(user, project_id, body.group_id, size=body.size)
    response.headers["Location"] = f"/api/v1/projects/{project_id}/patterns"
    return [FiledPatternRead.from_filed(f) for f in filed]


@project_router.delete(
    "/{group_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        404: {
            "model": ErrorResponse,
            "description": "No such project or folder, or the folder is not in it",
        }
    },
)
def unfile_pattern_group(
    project_id: int, group_id: int, user: CurrentUser, service: PatternGroupServiceDep
) -> None:
    """Take a pattern folder out of a project. Its files stay in her library."""
    service.unfile_from_project(user, project_id, group_id)
