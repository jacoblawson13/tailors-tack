from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models.stroke import STROKE_MAX_POINTS, STROKE_MAX_WIDTH, STROKE_MIN_WIDTH

# A fraction of the page, measured from its top-left corner.
Fraction = Annotated[float, Field(ge=0, le=1)]
# One point of a line: [x, y].
Point = tuple[Fraction, Fraction]
# Any colour from the colour picker, as "#rrggbb". Stored lowercase.
Color = Annotated[str, StringConstraints(to_lower=True, pattern=r"^#[0-9a-fA-F]{6}$")]


class StrokeCreate(BaseModel):
    page_number: Annotated[int, Field(ge=1, examples=[4])]
    # One point is a dot; the line joins the rest in order.
    points: Annotated[
        list[Point],
        Field(min_length=1, max_length=STROKE_MAX_POINTS, examples=[[[0.1, 0.2], [0.15, 0.22]]]),
    ]
    color: Annotated[Color, Field(examples=["#d81b60"])]
    width: Annotated[
        float,
        Field(
            ge=STROKE_MIN_WIDTH,
            le=STROKE_MAX_WIDTH,
            description="Thickness as a fraction of the page's width.",
            examples=[0.004],
        ),
    ]


class StrokeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pattern_id: int
    page_number: int
    # [[x, y], ...]. Plain lists, not tuples: the generated TypeScript client reads
    # JSON arrays as number[][] either way.
    points: list[list[float]]
    color: str
    width: float
    created_at: datetime


class StrokeBatchEdit(BaseModel):
    """One atomic drawing edit. Undo and redo use the same contract."""

    erase_ids: Annotated[list[Annotated[int, Field(ge=1)]], Field(max_length=100)] = Field(
        default_factory=list
    )
    restore_ids: Annotated[list[Annotated[int, Field(ge=1)]], Field(max_length=100)] = Field(
        default_factory=list
    )
    create: Annotated[list[StrokeCreate], Field(max_length=100)] = Field(default_factory=list)


class StrokeBatchResult(BaseModel):
    erased_ids: list[int]
    restored: list[StrokeRead]
    created: list[StrokeRead]
