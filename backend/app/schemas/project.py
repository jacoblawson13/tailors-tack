from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.models.project import (
    PROJECT_FABRIC_MAX_LENGTH,
    PROJECT_NAME_MAX_LENGTH,
    PROJECT_SIZE_MAX_LENGTH,
    ProjectPattern,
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
    """A new project on its own. Patterns are filed under it afterwards, each with a size."""

    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]
    fabric: Annotated[ProjectFabric, Field(examples=["Mid-weight washed linen, olive"])] = None


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    fabric: str | None
    created_at: datetime


class PatternFile(BaseModel):
    """File one of her patterns under a project, at the size she cut it."""

    pattern_id: Annotated[int, Field(ge=1)]
    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])] = None


class FiledPatternRead(BaseModel):
    """One pattern in a project."""

    project_id: int
    pattern_id: int
    pattern_title: str
    size: str | None
    # When the pattern was filed under the project.
    created_at: datetime

    @classmethod
    def from_filed(cls, filed: ProjectPattern) -> "FiledPatternRead":
        return cls(
            project_id=filed.project_id,
            pattern_id=filed.pattern_id,
            pattern_title=filed.pattern.title,
            size=filed.size,
            created_at=filed.created_at,
        )


class PatternProjectCreate(BaseModel):
    """Start a project from a pattern's page: a new project holding that pattern."""

    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]
    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])] = None
    fabric: Annotated[ProjectFabric, Field(examples=["Mid-weight washed linen, olive"])] = None


class PatternProjectRead(BaseModel):
    """A project as seen from one pattern filed under it: its size is this pattern's."""

    id: int
    pattern_id: int
    name: str
    size: str | None
    fabric: str | None
    created_at: datetime

    @classmethod
    def from_filed(cls, filed: ProjectPattern) -> "PatternProjectRead":
        return cls(
            id=filed.project.id,
            pattern_id=filed.pattern_id,
            name=filed.project.name,
            size=filed.size,
            fabric=filed.project.fabric,
            created_at=filed.project.created_at,
        )
