from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.models.pattern import PatternKind

# Validated types for the upload form's text fields. They are used as separate
# form parameters (not a form model) because FastAPI nests a form model under its
# own key when the same form also carries a file part.

# 200 characters is a technical guess, pending product owner confirmation.
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


def _blank_to_none(value: str | None) -> str | None:
    """Designer is optional; an empty box on the form means 'no designer'."""
    return value or None


Designer = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=200),
    AfterValidator(_blank_to_none),
]

DesignerTag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


def _unique_designer_tags(tags: list[str]) -> list[str]:
    normalized = [tag.casefold() for tag in tags]
    if len(normalized) != len(set(normalized)):
        raise ValueError("Designer Tags must be unique.")
    return tags


DesignerTags = Annotated[list[DesignerTag], AfterValidator(_unique_designer_tags)]


class ReadingPositionUpdate(BaseModel):
    page: int = Field(ge=1)


class PatternRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    designer: str | None
    designer_tags: list[str]
    kind: PatternKind
    file_size_bytes: int
    original_filename: str
    last_viewed_page: int | None
    created_at: datetime
    # Both null for a pattern in her library. For one in Recently Deleted, when she
    # deleted it and when it will be removed for good (derived, never stored).
    deleted_at: datetime | None
    purge_at: datetime | None


class PatternRestore(BaseModel):
    """Optional body for restore. A title restores it under a new name."""

    title: Title | None = None


class PatternUpdate(BaseModel):
    """Change a pattern's title, designer or kind. A field left out stays as it was.

    A blank or null designer clears it; the title and kind cannot be cleared.
    """

    title: Annotated[Title | None, Field(examples=["Sarah Wide Sleeve Sweater"])] = None
    designer: Annotated[Designer, Field(examples=["Elliott Makes"])] = None
    kind: Annotated[PatternKind | None, Field(examples=["instructions"])] = None


class PatternDesignerTags(BaseModel):
    designer_tags: DesignerTags


class DesignerTagRead(BaseModel):
    tag: str
