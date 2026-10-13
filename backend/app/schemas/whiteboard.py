from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

# Board pixels from the top-left corner. The board grows as clips move out, but
# a spot this far out is a bug or a typo, not an arrangement.
BoardPosition = Annotated[float, Field(ge=0, le=100_000)]
# A width she chose for a clip, in board pixels. The screen keeps clips between
# 96 and 1,600 pixels on their longer side; this only refuses nonsense.
BoardWidth = Annotated[float, Field(gt=0, le=1_600)]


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
    #: The width she chose, in board pixels; null means the clip's printed size.
    width: float | None
    moved_at: datetime


class WhiteboardDetail(WhiteboardRead):
    #: Clips she has moved, least recently moved first. Draw them in this order so
    #: the clip moved last is on top. Clips not listed have not been moved yet.
    items: list[WhiteboardItemRead]


class WhiteboardItemPlace(BaseModel):
    x: Annotated[BoardPosition, Field(examples=[320])]
    y: Annotated[BoardPosition, Field(examples=[48])]
    #: Leave it out (or null) for the clip's printed size. A PUT replaces the whole
    #: item, so a move must send the width again to keep it.
    width: Annotated[BoardWidth | None, Field(examples=[480])] = None
