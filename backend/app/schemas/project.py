from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.models.project import (
    PROJECT_FABRIC_MAX_LENGTH,
    PROJECT_NAME_MAX_LENGTH,
    PROJECT_SIZE_MAX_LENGTH,
)


def _blank_to_none(value: str | None) -> str | None:
    """An empty box on the form means 'not recorded'."""
    return value or None


ProjectName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=PROJECT_NAME_MAX_LENGTH)
]
ProjectSize = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=PROJECT_SIZE_MAX_LENGTH),
    AfterValidator(_blank_to_none),
]
ProjectFabric = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=PROJECT_FABRIC_MAX_LENGTH),
    AfterValidator(_blank_to_none),
]


class ProjectCreate(BaseModel):
    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]
    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])] = None
    fabric: Annotated[ProjectFabric, Field(examples=["Mid-weight washed linen, olive"])] = None


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pattern_id: int
    name: str
    size: str | None
    fabric: str | None
    created_at: datetime
