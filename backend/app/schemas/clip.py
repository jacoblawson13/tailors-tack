from datetime import datetime
from typing import Annotated, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.schemas.pattern import DesignerTags


def _blank_to_none(value: str | None) -> str | None:
    """A title is optional (AT-3.3); an empty box means 'untitled'."""
    return value or None


# 200 characters matches pattern titles; a technical guess pending product owner review.
ClipTitle = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=200),
    AfterValidator(_blank_to_none),
]

# Fractions of the page, measured from its top-left corner.
Fraction = Annotated[float, Field(ge=0, le=1)]
Extent = Annotated[float, Field(gt=0, le=1)]

# Rounding in the browser can push a box that touches the page edge a hair past it.
_EDGE_TOLERANCE = 1e-6


class ClipCreate(BaseModel):
    page_number: Annotated[int, Field(ge=1, examples=[3])]
    x: Annotated[Fraction, Field(examples=[0.1])]
    y: Annotated[Fraction, Field(examples=[0.2])]
    width: Annotated[Extent, Field(examples=[0.5])]
    height: Annotated[Extent, Field(examples=[0.25])]
    title: Annotated[ClipTitle, Field(examples=["Yardage"])] = None

    project_id: Annotated[int | None, Field(ge=1)] = None
    tags: DesignerTags = Field(default_factory=list)

    @model_validator(mode="after")
    def _inside_the_page(self) -> Self:
        if self.x + self.width > 1 + _EDGE_TOLERANCE:
            raise ValueError("The clip runs past the right edge of the page.")
        if self.y + self.height > 1 + _EDGE_TOLERANCE:
            raise ValueError("The clip runs past the bottom edge of the page.")
        return self


class ClipProject(BaseModel):
    project_id: Annotated[int | None, Field(ge=1)] = None


class ClipRename(BaseModel):
    title: Annotated[ClipTitle, Field(examples=["Yardage"])] = None


class ClipDescription(BaseModel):
    """Arbitrary free text, no application-imposed character limit."""

    description: str


class ClipTags(BaseModel):
    tags: DesignerTags


class SnapshotLineRead(BaseModel):
    """A drawn line copied into the clip when it was made. Points are fractions of
    the whole page, like a stroke's; draw them through the clip's box."""

    points: list[list[float]]
    color: str
    width: float


class ClipRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pattern_id: int
    project_id: int | None
    page_number: int
    x: float
    y: float
    width: float
    height: float
    title: str | None
    description: str
    tags: list[str]
    strokes_snapshot: list[SnapshotLineRead]
    created_at: datetime
