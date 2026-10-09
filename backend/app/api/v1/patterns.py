from typing import Annotated

from fastapi import APIRouter, File, Form, Query, Response, UploadFile, status
from starlette.responses import FileResponse

from app.api.v1.dependencies import CurrentUser, PatternServiceDep
from app.models.pattern import PatternSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.pattern import Designer, PatternRead, Title

router = APIRouter(
    prefix="/patterns",
    tags=["patterns"],
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        409: {"model": ErrorResponse, "description": "She already has a pattern with this title"},
        413: {"model": ErrorResponse, "description": "File is over 100 MB"},
        422: {"model": ErrorResponse, "description": "Missing title, or the file is not a PDF"},
    },
)
def upload_pattern(
    title: Annotated[Title, Form(examples=["Sarah Wide Sleeve Sweater"])],
    file: Annotated[UploadFile, File(description="The pattern PDF, up to 100 MB.")],
    response: Response,
    user: CurrentUser,
    service: PatternServiceDep,
    designer: Annotated[Designer, Form(examples=["Elliott Makes"])] = None,
) -> PatternRead:
    """Add a PDF to the signed-in user's library."""
    pattern = service.upload(
        user,
        title=title,
        designer=designer,
        filename=file.filename,
        stream=file.file,
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern.id}"
    return PatternRead.model_validate(pattern)


@router.get("")
def list_patterns(
    user: CurrentUser,
    service: PatternServiceDep,
    q: Annotated[
        str | None, Query(max_length=200, description="Search title and designer.")
    ] = None,
    sort: PatternSort = PatternSort.CREATED_AT_DESC,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[PatternRead]:
    """The signed-in user's patterns. Never anyone else's. Newest first by default."""
    result = service.list(user, q=q, sort=sort, page=page, page_size=page_size)
    return Page[PatternRead](
        items=[PatternRead.model_validate(p) for p in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/{pattern_id}",
    responses={404: {"model": ErrorResponse, "description": "No such pattern in her library"}},
)
def read_pattern(pattern_id: int, user: CurrentUser, service: PatternServiceDep) -> PatternRead:
    return PatternRead.model_validate(service.get(user, pattern_id))


@router.get(
    "/{pattern_id}/file",
    responses={404: {"model": ErrorResponse, "description": "No such pattern in her library"}},
)
def read_pattern_file(
    pattern_id: int,
    user: CurrentUser,
    service: PatternServiceDep,
) -> FileResponse:
    pattern, path = service.file_path(user, pattern_id)
    safe_filename = pattern.original_filename.encode("ascii", errors="ignore").decode("ascii")
    safe_filename = safe_filename.strip() or "pattern.pdf"
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=safe_filename,
        headers={
            "Content-Disposition": f'inline; filename="{safe_filename}"',
            "X-Frame-Options": "SAMEORIGIN",
            "Content-Security-Policy": "frame-ancestors 'self'",
        },
    )
