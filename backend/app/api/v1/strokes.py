from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, StrokeServiceDep
from app.models.stroke import StrokeSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.stroke import StrokeBatchEdit, StrokeBatchResult, StrokeCreate, StrokeRead

router = APIRouter(
    prefix="/patterns/{pattern_id}/strokes",
    tags=["strokes"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {"model": ErrorResponse, "description": "No such pattern or line in her library"},
    },
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "Bad points, colour or thickness"}},
)
def create_stroke(
    pattern_id: int,
    stroke: StrokeCreate,
    response: Response,
    user: CurrentUser,
    service: StrokeServiceDep,
) -> StrokeRead:
    """Save one line drawn on a page of the pattern."""
    created = service.create(
        user,
        pattern_id,
        page_number=stroke.page_number,
        points=stroke.points,
        color=stroke.color,
        width=stroke.width,
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/strokes/{created.id}"
    return StrokeRead.model_validate(created)


@router.get("")
def list_strokes(
    pattern_id: int,
    user: CurrentUser,
    service: StrokeServiceDep,
    page_number: Annotated[
        int | None, Query(ge=1, description="Only the lines on this page of the PDF.")
    ] = None,
    sort: StrokeSort = StrokeSort.CREATED_AT,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[StrokeRead]:
    """This pattern's lines, in drawing order by default. Never another pattern's."""
    result = service.list(
        user, pattern_id, page_number=page_number, sort=sort, page=page, page_size=page_size
    )
    return Page[StrokeRead](
        items=[StrokeRead.model_validate(s) for s in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/batch",
    responses={409: {"model": ErrorResponse, "description": "Invalid stroke state"}},
)
def batch_edit_strokes(
    pattern_id: int, edit: StrokeBatchEdit, user: CurrentUser, service: StrokeServiceDep
) -> StrokeBatchResult:
    """Change several strokes together. Supports partial eraser and atomic undo/redo."""
    erased, restored, created = service.batch_edit(user, pattern_id, edit)
    return StrokeBatchResult(
        erased_ids=erased,
        restored=[StrokeRead.model_validate(stroke) for stroke in restored],
        created=[StrokeRead.model_validate(stroke) for stroke in created],
    )


@router.delete("/{stroke_id}", status_code=status.HTTP_204_NO_CONTENT)
def erase_stroke(
    pattern_id: int, stroke_id: int, user: CurrentUser, service: StrokeServiceDep
) -> Response:
    """Erase a line. Undo can bring it back with `restore`."""
    service.erase(user, pattern_id, stroke_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{stroke_id}/restore",
    responses={409: {"model": ErrorResponse, "description": "The line was never erased"}},
)
def restore_stroke(
    pattern_id: int, stroke_id: int, user: CurrentUser, service: StrokeServiceDep
) -> StrokeRead:
    """Bring back an erased line (undoing the eraser)."""
    return StrokeRead.model_validate(service.restore(user, pattern_id, stroke_id))
