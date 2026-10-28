from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, WhiteboardServiceDep
from app.models.whiteboard import WhiteboardSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.whiteboard import (
    WhiteboardDetail,
    WhiteboardItemPlace,
    WhiteboardItemRead,
    WhiteboardRead,
)

router = APIRouter(
    prefix="/patterns/{pattern_id}/whiteboards",
    tags=["whiteboards"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {
            "model": ErrorResponse,
            "description": "No such pattern, whiteboard or clip in her library",
        },
    },
)


@router.get("")
def list_whiteboards(
    pattern_id: int,
    user: CurrentUser,
    service: WhiteboardServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search board names.")] = None,
    sort: WhiteboardSort = WhiteboardSort.CREATED_AT,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[WhiteboardRead]:
    """This pattern's whiteboards. For now each pattern has one, called "Clips"."""
    result = service.list(user, pattern_id, q=q, sort=sort, page=page, page_size=page_size)
    return Page[WhiteboardRead](
        items=[WhiteboardRead.model_validate(w) for w in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{whiteboard_id}")
def read_whiteboard(
    pattern_id: int, whiteboard_id: int, user: CurrentUser, service: WhiteboardServiceDep
) -> WhiteboardDetail:
    """The board and where each moved clip sits on it."""
    whiteboard = service.get(user, pattern_id, whiteboard_id)
    items = service.items(user, pattern_id, whiteboard_id)
    return WhiteboardDetail(
        **WhiteboardRead.model_validate(whiteboard).model_dump(),
        items=[WhiteboardItemRead.model_validate(i) for i in items],
    )


@router.get("/{whiteboard_id}/items/{clip_id}")
def read_whiteboard_item(
    pattern_id: int,
    whiteboard_id: int,
    clip_id: int,
    user: CurrentUser,
    service: WhiteboardServiceDep,
) -> WhiteboardItemRead:
    return WhiteboardItemRead.model_validate(
        service.get_item(user, pattern_id, whiteboard_id, clip_id)
    )


@router.put(
    "/{whiteboard_id}/items/{clip_id}",
    responses={201: {"model": WhiteboardItemRead, "description": "First time on this board"}},
)
def place_clip(
    pattern_id: int,
    whiteboard_id: int,
    clip_id: int,
    spot: WhiteboardItemPlace,
    response: Response,
    user: CurrentUser,
    service: WhiteboardServiceDep,
) -> WhiteboardItemRead:
    """Move or resize a clip on the board. 201 the first time, 200 after that."""
    placement = service.place(
        user, pattern_id, whiteboard_id, clip_id, x=spot.x, y=spot.y, width=spot.width
    )
    if placement.created:
        response.status_code = status.HTTP_201_CREATED
        response.headers["Location"] = (
            f"/api/v1/patterns/{pattern_id}/whiteboards/{whiteboard_id}/items/{clip_id}"
        )
    return WhiteboardItemRead.model_validate(placement.item)


@router.delete("/{whiteboard_id}/items/{clip_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_clip(
    pattern_id: int,
    whiteboard_id: int,
    clip_id: int,
    user: CurrentUser,
    service: WhiteboardServiceDep,
) -> Response:
    """Take a clip off the board. The clip stays in the pattern, back in the sidebar."""
    service.remove(user, pattern_id, whiteboard_id, clip_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
