from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.v1.dependencies import CurrentUser, NoteServiceDep
from app.models.note import NoteSort
from app.schemas.common import ErrorResponse, Page
from app.schemas.note import NoteCreate, NoteEdit, NoteRead

router = APIRouter(
    prefix="/patterns/{pattern_id}/notes",
    tags=["notes"],
    responses={
        401: {"model": ErrorResponse, "description": "Not signed in"},
        404: {
            "model": ErrorResponse,
            "description": "No such pattern, note or project in her library",
        },
    },
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse, "description": "Empty or too long, or no page"}},
)
def create_note(
    pattern_id: int,
    note: NoteCreate,
    response: Response,
    user: CurrentUser,
    service: NoteServiceDep,
) -> NoteRead:
    """Save a typed note for one page of the pattern, or of one of its projects."""
    created = service.create(
        user,
        pattern_id,
        page_number=note.page_number,
        body=note.body,
        project_id=note.project_id,
    )
    response.headers["Location"] = f"/api/v1/patterns/{pattern_id}/notes/{created.id}"
    return NoteRead.model_validate(created)


@router.get("")
def list_notes(
    pattern_id: int,
    user: CurrentUser,
    service: NoteServiceDep,
    page_number: Annotated[
        int | None, Query(ge=1, description="Only the notes for this page of the PDF.")
    ] = None,
    project_id: Annotated[
        int | None, Query(ge=1, description="Only the notes belonging to this project.")
    ] = None,
    q: Annotated[str | None, Query(max_length=200, description="Search note text.")] = None,
    sort: NoteSort = NoteSort.CREATED_AT,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
) -> Page[NoteRead]:
    """This pattern's notes, oldest first by default. Never another pattern's."""
    result = service.list(
        user,
        pattern_id,
        page_number=page_number,
        project_id=project_id,
        q=q,
        sort=sort,
        page=page,
        page_size=page_size,
    )
    return Page[NoteRead](
        items=[NoteRead.model_validate(n) for n in result.items],
        total=result.total,
        page=page,
        page_size=page_size,
    )


@router.get("/{note_id}")
def read_note(
    pattern_id: int, note_id: int, user: CurrentUser, service: NoteServiceDep
) -> NoteRead:
    return NoteRead.model_validate(service.get(user, pattern_id, note_id))


@router.patch("/{note_id}")
def edit_note(
    pattern_id: int,
    note_id: int,
    changes: NoteEdit,
    user: CurrentUser,
    service: NoteServiceDep,
) -> NoteRead:
    """Replace the note's text."""
    return NoteRead.model_validate(service.edit(user, pattern_id, note_id, changes.body))


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    pattern_id: int, note_id: int, user: CurrentUser, service: NoteServiceDep
) -> Response:
    service.delete(user, pattern_id, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
