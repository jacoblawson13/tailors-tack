from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models.note import NOTE_BODY_MAX_LENGTH

# Surrounding spaces are trimmed; a note with nothing left to read is refused (422).
NoteBody = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=NOTE_BODY_MAX_LENGTH),
]


class NoteCreate(BaseModel):
    page_number: Annotated[int, Field(ge=1, examples=[4])]
    body: Annotated[NoteBody, Field(examples=["Used a 1 cm seam allowance here; fit was good."])]


class NoteEdit(BaseModel):
    """Only the text changes. The note stays on its page."""

    body: Annotated[NoteBody, Field(examples=["Next time, ease the sleeve cap more."])]


class NoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pattern_id: int
    page_number: int
    body: str
    created_at: datetime
