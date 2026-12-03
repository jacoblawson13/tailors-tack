from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import ClipServiceDep, CurrentUser
from app.models.clip import ClipSort
from app.schemas.clip import (
    ClipCreate,
    ClipDescription,
    ClipProject,
    ClipRead,
    ClipRename,
    ClipTags,
)
from app.schemas.common import ErrorResponse, Page

router = APIRouter(
    prefix="/patterns/{pattern_id}/clips",
    tags=["clips"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such pattern or clip in her library"},
    },
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "The rectangle is not on the page"}},
)
def create_clip(
    pattern_id: int,
    clip: ClipCreate,
    response: Response,
    user: CurrentUser,
    service: ClipServiceDep,
) -> ClipRead:
    """Save a rectangle from one page of the pattern as a clip."""
    created = service.create(
        user,
        pattern_id,
        page_number=clip.page_number,
        x=clip.x,
        y=clip.y,
        width=clip.width,
        height=clip.height,
        title=clip.title,
        tags=clip.tags,
        project_id=clip.project_id,
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/clips/{created.id}"
    return ClipRead.model_validate(created)


@router.get("")
def list_clips(
    pattern_id: int,
    user: CurrentUser,
    service: ClipServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search clip titles.")] = None,
    sort: ClipSort = ClipSort.CREATED_AT,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[ClipRead]:
    """This pattern's clips, oldest first by default. Never another pattern's."""
    result = service.list(user, pattern_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[ClipRead](
        items=[ClipRead.model_validate(c) for c in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{clip_id}")
def read_clip(
    pattern_id: int, clip_id: int, user: CurrentUser, service: ClipServiceDep
) -> ClipRead:
    return ClipRead.model_validate(service.get(user, pattern_id, clip_id))


@router.patch("/{clip_id}")
def rename_clip(
    pattern_id: int,
    clip_id: int,
    changes: ClipRename,
    user: CurrentUser,
    service: ClipServiceDep,
) -> ClipRead:
    """Change the title. An empty title makes the clip untitled."""
    return ClipRead.model_validate(service.rename(user, pattern_id, clip_id, changes.title))


@router.patch("/{clip_id}/project")
def assign_clip_project(
    pattern_id: int, clip_id: int, changes: ClipProject, user: CurrentUser, service: ClipServiceDep
) -> ClipRead:
    """File a clip under a project containing the PDF, or mark it unassigned."""
    return ClipRead.model_validate(
        service.assign_project(user, pattern_id, clip_id, changes.project_id)
    )


@router.patch("/{clip_id}/description")
def update_clip_description(
    pattern_id: int,
    clip_id: int,
    changes: ClipDescription,
    user: CurrentUser,
    service: ClipServiceDep,
) -> ClipRead:
    """Autosave PDF-owned clip text, preserving its title and rectangle."""
    return ClipRead.model_validate(
        service.update_description(user, pattern_id, clip_id, changes.description)
    )


@router.delete("/{clip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_clip(
    pattern_id: int, clip_id: int, user: CurrentUser, service: ClipServiceDep
) -> Response:
    service.delete(user, pattern_id, clip_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{clip_id}/tags")
def update_clip_tags(
    pattern_id: int,
    clip_id: int,
    changes: ClipTags,
    user: CurrentUser,
    service: ClipServiceDep,
) -> ClipRead:
    """Replace a clip's tags. An empty list removes all its tags."""
    return ClipRead.model_validate(service.update_tags(user, pattern_id, clip_id, changes.tags))


library_router = APIRouter(
    prefix="/clips",
    tags=["clips"],
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)


@library_router.get("")
def list_library_clips(
    user: CurrentUser,
    service: ClipServiceDep,
    q: Annotated[
        str | None,
        Query(max_length=200, description="Search clip or pattern title, designer and tags."),
    ] = None,
    tag: Annotated[
        str | None, Query(description="Exact clip tag, ignoring case and surrounding whitespace.")
    ] = None,
    sort: ClipSort = ClipSort.CREATED_AT_DESC,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[ClipRead]:
    """Clips across all of the signed-in user's active patterns."""
    result = service.library(user, q=q, tag=tag, sort=sort, page=page, page_size=page_size)
    return Page[ClipRead](
        items=[ClipRead.model_validate(c) for c in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )
