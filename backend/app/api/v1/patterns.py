from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, Query, Response, UploadFile, status
from starlette.responses import FileResponse

from app.api.v1.dependencies import (
    CurrentUser,
    PatternGroupServiceDep,
    PatternServiceDep,
    PrintServiceDep,
)
from app.models.pattern import Pattern, PatternKind, PatternSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.pattern import (
    Designer,
    DesignerTagRead,
    DesignerTags,
    KindName,
    KindNameRead,
    PatternDesignerTags,
    PatternRead,
    PatternRestore,
    PatternUpdate,
    ReadingPositionUpdate,
    Title,
)
from app.schemas.pattern_group import GroupName
from app.services.pattern_service import IncomingFile

router = APIRouter(
    prefix="/patterns",
    tags=["patterns"],
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"model": ErrorResponse, "description": "No such pattern folder (`group_id`)"},
        409: {
            "model": ErrorResponse,
            "description": "She already has a pattern with this title (`duplicate_title`), "
            "or a pattern folder with the new folder's name (`duplicate_group_name`)",
        },
        413: {
            "model": ErrorResponse,
            "description": "Files are over 100 MB, or a photo is over 50 megapixels",
        },
        422: {
            "model": ErrorResponse,
            "description": "Missing title, a file that is not a PDF or photo, a damaged photo, "
            "or a PDF sent along with other files, or both `group_id` and `new_group_name`",
        },
    },
)
def upload_pattern(
    title: Annotated[Title, Form(examples=["Sarah Wide Sleeve Sweater"])],
    file: Annotated[
        list[UploadFile],
        File(
            description=(
                "One PDF, or one or more photos (JPG, PNG, HEIC) that become one PDF, "
                "a page per photo in the order sent. Up to 100 MB."
            )
        ),
    ],
    response: Response,
    user: CurrentUser,
    service: PatternServiceDep,
    groups: PatternGroupServiceDep,
    designer: Annotated[Designer, Form(examples=["Elliott Makes"])] = None,
    designer_tags: Annotated[DesignerTags | None, Form()] = None,
    kind: Annotated[PatternKind, Form(description="What the PDF is.")] = PatternKind.PATTERN,
    kind_name: Annotated[
        KindName, Form(description='Her name for an "other" PDF. Ignored for the other kinds.')
    ] = None,
    group_id: Annotated[
        int | None, Form(ge=1, description="Put it in this pattern folder of hers.")
    ] = None,
    new_group_name: Annotated[
        GroupName | None,
        Form(
            description='Make a new pattern folder with this name, such as "Fall Dress", '
            "and put it there."
        ),
    ] = None,
) -> PatternRead:
    """Add a PDF to the signed-in user's library, optionally into a pattern folder."""
    group = groups.target_for_upload(user, group_id=group_id, new_group_name=new_group_name)
    pattern = service.upload(
        user,
        title=title,
        designer=designer,
        designer_tags=designer_tags or [],
        kind=kind,
        kind_name=kind_name,
        files=[IncomingFile(filename=f.filename, stream=f.file) for f in file],
        group=group,
    )
    groups.after_upload(user, pattern)
    response.headers["Location"] = f"/api/v1/patterns/{pattern.id}"
    return PatternRead.model_validate(pattern)


@router.get("/kind-names")
def list_kind_names(
    user: CurrentUser,
    service: PatternServiceDep,
    q: Annotated[str | None, Query(max_length=200, description="Search her own types.")] = None,
    sort: Literal["name"] = "name",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[KindNameRead]:
    """Types she named herself, from the signed-in user's PDFs in her library."""
    result = service.list_kind_names(user, q=q, page=page, page_size=page_size)
    return Page[KindNameRead](
        items=[KindNameRead(name=name) for name in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/designer-tags")
def list_designer_tags(
    user: CurrentUser,
    service: PatternServiceDep,
    q: Annotated[
        str | None, Query(max_length=200, description="Search saved Designer Tags.")
    ] = None,
    sort: Literal["tag"] = "tag",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[DesignerTagRead]:
    """Reusable Designer Tags from the signed-in user's active patterns."""
    result = service.list_designer_tags(user, q=q, page=page, page_size=page_size)
    return Page[DesignerTagRead](
        items=[DesignerTagRead(tag=tag) for tag in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("")
def list_patterns(
    user: CurrentUser,
    service: PatternServiceDep,
    q: Annotated[
        str | None,
        Query(max_length=200, description="Search title, designer, Designer Tags and clip tags."),
    ] = None,
    sort: PatternSort = PatternSort.CREATED_AT_DESC,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    deleted: Annotated[
        bool, Query(description="List her Recently Deleted instead of her library.")
    ] = False,
    available_offline: Annotated[
        bool | None,
        Query(description="Only PDFs she did (true) or did not (false) make available offline."),
    ] = None,
    group_id: Annotated[
        int | None, Query(ge=1, description="Only the files in this pattern folder.")
    ] = None,
    grouped: Annotated[
        bool | None,
        Query(description="Only files in a pattern folder (true) or on their own (false)."),
    ] = None,
) -> Page[PatternRead]:
    """The signed-in user's patterns. Never anyone else's. Newest first by default."""
    result = service.list(
        user,
        q=q,
        sort=sort,
        page=page,
        page_size=page_size,
        deleted=deleted,
        available_offline=available_offline,
        group_id=group_id,
        grouped=grouped,
    )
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


@router.patch(
    "/{pattern_id}",
    responses={
        404: {"model": ErrorResponse, "description": "No such pattern in her library"},
        409: {"model": ErrorResponse, "description": "She already has a pattern with this title"},
        422: {"model": ErrorResponse, "description": "A blank title, or a field too long"},
    },
)
def update_pattern(
    pattern_id: int, body: PatternUpdate, user: CurrentUser, service: PatternServiceDep
) -> PatternRead:
    """Change a pattern's title, designer or kind. Fields left out stay as they were."""
    pattern = service.update(
        user,
        pattern_id,
        title=body.title,
        designer=body.designer,
        designer_set="designer" in body.model_fields_set,
        kind=body.kind,
        kind_name=body.kind_name,
    )
    return PatternRead.model_validate(pattern)


@router.put(
    "/{pattern_id}/designer-tags",
    responses={404: {"model": ErrorResponse, "description": "No such pattern in her library"}},
)
def update_pattern_designer_tags(
    pattern_id: int,
    update: PatternDesignerTags,
    user: CurrentUser,
    service: PatternServiceDep,
) -> PatternRead:
    """Replace the Designer Tags on one of the signed-in user's patterns."""
    pattern = service.update_designer_tags(user, pattern_id, update.designer_tags)
    return PatternRead.model_validate(pattern)


@router.put(
    "/{pattern_id}/reading-position",
    responses={
        404: {"model": ErrorResponse, "description": "No such pattern in her library"},
        422: {"model": ErrorResponse, "description": "Page must be at least 1"},
    },
)
def update_reading_position(
    pattern_id: int,
    position: ReadingPositionUpdate,
    user: CurrentUser,
    service: PatternServiceDep,
) -> PatternRead:
    """Save the last page viewed for this pattern."""
    pattern = service.update_reading_position(user, pattern_id, position.page)
    return PatternRead.model_validate(pattern)


_OFFLINE_RESPONSES: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorResponse, "description": "No such pattern in her library"},
}


@router.post(
    "/{pattern_id}/make-available-offline",
    responses={
        **_OFFLINE_RESPONSES,
        409: {
            "model": ErrorResponse,
            "description": "It is already available offline (`already_available_offline`)",
        },
    },
)
def make_pattern_available_offline(
    pattern_id: int, user: CurrentUser, service: PatternServiceDep
) -> PatternRead:
    """Keep this PDF on every device she signs in on (Sprint 4 item 8)."""
    return PatternRead.model_validate(service.make_available_offline(user, pattern_id))


@router.post(
    "/{pattern_id}/remove-download",
    responses={
        **_OFFLINE_RESPONSES,
        409: {
            "model": ErrorResponse,
            "description": "It is not available offline (`not_available_offline`)",
        },
    },
)
def remove_pattern_download(
    pattern_id: int, user: CurrentUser, service: PatternServiceDep
) -> PatternRead:
    """Stop keeping this PDF offline. Each device deletes its copy when it next checks."""
    return PatternRead.model_validate(service.remove_download(user, pattern_id))


@router.delete(
    "/{pattern_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorResponse, "description": "No such pattern in her library"}},
)
def delete_pattern(pattern_id: int, user: CurrentUser, service: PatternServiceDep) -> None:
    """Move a pattern, with its clips and whiteboard, to Recently Deleted for 30 days."""
    service.delete(user, pattern_id)


_TRASH_RESPONSES: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorResponse, "description": "No such pattern in her Recently Deleted"},
    409: {"model": ErrorResponse, "description": "The pattern is still in her library"},
}


@router.post(
    "/{pattern_id}/restore",
    responses={
        404: _TRASH_RESPONSES[404],
        409: {
            "model": ErrorResponse,
            "description": "The pattern is still in her library (`pattern_not_deleted`), "
            "or its title is taken (`duplicate_title`)",
        },
    },
)
def restore_pattern(
    pattern_id: int,
    user: CurrentUser,
    service: PatternServiceDep,
    restore: PatternRestore | None = None,
) -> PatternRead:
    """Bring a pattern back from Recently Deleted, optionally under a new title."""
    title = restore.title if restore else None
    return PatternRead.model_validate(service.restore(user, pattern_id, title=title))


@router.post(
    "/{pattern_id}/delete-forever",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_TRASH_RESPONSES,
)
def delete_pattern_forever(pattern_id: int, user: CurrentUser, service: PatternServiceDep) -> None:
    """Remove a pattern in Recently Deleted for good, with its file, clips and whiteboard."""
    service.delete_forever(user, pattern_id)


@router.get(
    "/{pattern_id}/file",
    responses={
        404: {"model": ErrorResponse, "description": "No such pattern in her library"},
        422: {
            "model": ErrorResponse,
            "description": "Drawings asked for, but the file is locked or damaged",
        },
    },
)
def read_pattern_file(
    pattern_id: int,
    user: CurrentUser,
    service: PatternServiceDep,
    print_service: PrintServiceDep,
    drawings: Annotated[
        bool,
        Query(
            description="A print copy with her drawings on its pages. The saved file is unchanged."
        ),
    ] = False,
) -> Response:
    headers = {
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
    }
    if drawings:
        pattern, pdf = print_service.with_drawings(user, pattern_id)
        # Built fresh each time, so a line drawn a moment ago is always in it.
        headers["Content-Disposition"] = f'inline; filename="{_download_name(pattern)}"'
        headers["Cache-Control"] = "no-store"
        return Response(content=pdf, media_type="application/pdf", headers=headers)
    pattern, path = service.file_path(user, pattern_id)
    safe_filename = _download_name(pattern)
    headers["Content-Disposition"] = f'inline; filename="{safe_filename}"'
    return FileResponse(path, media_type="application/pdf", filename=safe_filename, headers=headers)


def _download_name(pattern: Pattern) -> str:
    safe_filename = pattern.original_filename.encode("ascii", errors="ignore").decode("ascii")
    return safe_filename.strip() or "pattern.pdf"
