from datetime import date, datetime
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.models.pattern import PatternKind
from app.models.project import (
    MAX_SALE_PRICE_CENTS,
    PROJECT_NAME_MAX_LENGTH,
    PROJECT_SIZE_MAX_LENGTH,
    Project,
    ProjectPattern,
    ProjectPhoto,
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


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """A new project on its own. Patterns are filed under it afterwards, each with a size."""

    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]


SalePriceCents = Annotated[
    int | None,
    Field(
        ge=0,
        le=MAX_SALE_PRICE_CENTS,
        examples=[8500],
        description="What she sold the finished make for, in cents. Null: not sold.",
    ),
]


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """Rename a project, set or clear its sale price, or change the day it was finished.

    Fields left out are not changed. `sale_price_cents: null` clears the price.
    `completed_on` can be changed only on a complete project (409
    `project_not_complete`); to complete one, `POST /projects/{id}/complete`.
    """

    name: Annotated[ProjectName | None, Field(examples=["Linen summer dress"])] = None
    sale_price_cents: SalePriceCents = None
    completed_on: Annotated[date | None, Field(examples=["2026-12-07"])] = None


class ProjectComplete(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """Mark a project complete. The day is required; the sale price is optional and,
    when left out, keeps what she already entered."""

    completed_on: Annotated[date, Field(examples=["2026-12-07"])]
    sale_price_cents: SalePriceCents = None


class ProjectPhotoRead(BaseModel):
    """A photo of the finished make. The JPEG is at `image_url`."""

    id: int
    project_id: int
    width: int
    height: int
    created_at: datetime
    image_url: str

    @classmethod
    def from_photo(cls, photo: ProjectPhoto) -> Self:
        return cls(
            id=photo.id,
            project_id=photo.project_id,
            width=photo.width,
            height=photo.height,
            created_at=photo.created_at,
            image_url=f"/api/v1/projects/{photo.project_id}/photos/{photo.id}/image",
        )


class ProjectRead(BaseModel):
    """A project, with what its tile shows. The count is worked out on every read."""

    id: int
    name: str
    # Patterns in her library (not Recently Deleted) filed under it.
    pattern_count: int
    # Checklist steps ticked, and all steps she has not removed. Counted on every read.
    steps_done: int
    steps_total: int
    # She chose "Make available offline"; every device she signs in on downloads it.
    available_offline: bool
    # Sprint 5 feature 2. `is_complete` is worked out from `completed_on`.
    is_complete: bool
    completed_on: date | None
    sale_price_cents: int | None
    created_at: datetime
    # Set only in Recently Deleted: when she deleted it, and when it goes for good.
    deleted_at: datetime | None
    purge_at: datetime | None

    @classmethod
    def from_project(
        cls,
        project: Project,
        *,
        pattern_count: int,
        steps_done: int = 0,
        steps_total: int = 0,
    ) -> Self:
        return cls(
            id=project.id,
            name=project.name,
            pattern_count=pattern_count,
            steps_done=steps_done,
            steps_total=steps_total,
            available_offline=project.available_offline,
            is_complete=project.is_complete,
            completed_on=project.completed_on,
            sale_price_cents=project.sale_price_cents,
            created_at=project.created_at,
            deleted_at=project.deleted_at,
            purge_at=project.purge_at,
        )


class PatternFile(BaseModel):
    """File one of her patterns under a project, at the size she cut it."""

    pattern_id: Annotated[int, Field(ge=1)]
    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])] = None


class MaterialInput(BaseModel):
    """One ordered line of a pattern's materials list."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    quantity: str | None = None
    unit: str | None = None


class MaterialRead(MaterialInput):
    id: int
    position: int


class FiledMaterialsUpdate(BaseModel):
    """Atomic replacement of notes and ordered materials for one filing."""

    material_notes: str = ""
    materials: list[MaterialInput] = Field(default_factory=list)


class ProjectDeleteRead(BaseModel):
    """What deleting a project did, for the message she sees."""

    project_id: int
    # Titles of the patterns that were in it. Deleting a project never deletes a
    # pattern: they all stay in her library.
    kept_patterns: list[str]


class FiledPatternUpdate(BaseModel):
    """Change the size she is cutting of a pattern in this project. Blank or null clears it."""

    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])]


class FiledPatternMove(BaseModel):
    """Move a pattern from this project to another of hers, keeping its size."""

    project_id: Annotated[int, Field(ge=1)]


class FiledPatternRead(BaseModel):
    """One pattern in a project."""

    project_id: int
    pattern_id: int
    pattern_title: str
    # What the PDF is, so a project can label its pattern, instructions and so on.
    pattern_kind: PatternKind
    # Her own name for an "other" PDF, or null.
    pattern_kind_name: str | None
    # The pattern folder the file is in, so a project can show "Fall Dress" (Sprint 5).
    pattern_group_id: int | None = None
    pattern_group_name: str | None = None
    size: str | None
    material_notes: str
    materials: list[MaterialRead]
    # When the pattern was filed under the project.
    created_at: datetime

    @classmethod
    def from_filed(cls, filed: ProjectPattern) -> "FiledPatternRead":
        return cls(
            project_id=filed.project_id,
            pattern_id=filed.pattern_id,
            pattern_title=filed.pattern.title,
            pattern_kind=filed.pattern.kind,
            pattern_kind_name=filed.pattern.kind_name,
            pattern_group_id=filed.pattern.group_id,
            pattern_group_name=filed.pattern.group_name,
            size=filed.size,
            material_notes=filed.material_notes,
            materials=[
                MaterialRead(
                    id=m.id,
                    name=m.name,
                    quantity=m.quantity,
                    unit=m.unit,
                    position=m.position,
                )
                for m in filed.materials
            ],
            created_at=filed.created_at,
        )


class PatternProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """Start a project from a pattern's page: a new project holding that pattern."""

    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]
    size: Annotated[ProjectSize, Field(examples=["12, graded to 14 at the hip"])] = None


class PatternProjectRead(BaseModel):
    """A project as seen from one pattern filed under it: its size is this pattern's."""

    id: int
    pattern_id: int
    name: str
    size: str | None
    material_notes: str
    materials: list[MaterialRead]
    created_at: datetime

    @classmethod
    def from_filed(cls, filed: ProjectPattern) -> "PatternProjectRead":
        return cls(
            id=filed.project.id,
            pattern_id=filed.pattern_id,
            name=filed.project.name,
            size=filed.size,
            material_notes=filed.material_notes,
            materials=[
                MaterialRead(
                    id=m.id,
                    name=m.name,
                    quantity=m.quantity,
                    unit=m.unit,
                    position=m.position,
                )
                for m in filed.materials
            ],
            created_at=filed.project.created_at,
        )
