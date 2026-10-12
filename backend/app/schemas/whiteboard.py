from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

# Board pixels from the top-left corner. The board grows as clips move out, but
# a spot this far out is a bug or a typo, not an arrangement.
BoardPosition = Annotated[float, Field(ge=0, le=100_000)]


class WhiteboardRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pattern_id: int
    name: str
    created_at: datetime


class WhiteboardItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    clip_id: int
    x: float
    y: float
    moved_at: datetime


class WhiteboardDetail(WhiteboardRead):
    #: Clips she has moved, least recently moved first. Draw them in this order so
    #: the clip moved last is on top. Clips not listed have not been moved yet.
    items: list[WhiteboardItemRead]


class WhiteboardItemPlace(BaseModel):
    x: Annotated[BoardPosition, Field(examples=[320])]
    y: Annotated[BoardPosition, Field(examples=[48])]
