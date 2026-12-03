from datetime import datetime
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.models.pattern import PatternKind
from app.models.project import (
    PROJECT_NAME_MAX_LENGTH,
    PROJECT_SIZE_MAX_LENGTH,
    Project,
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


ParentId = Annotated[int | None, Field(ge=1, description="The folder it sits in; null for none.")]


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """A new project on its own. Patterns are filed under it afterwards, each with a size."""

    name: Annotated[ProjectName, Field(examples=["Linen summer dress"])]
    parent_id: ParentId = None


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    """Rename a project."""

    name: Annotated[ProjectName | None, Field(examples=["Linen summer dress"])] = None


class ProjectMove(BaseModel):
    """Put a project inside another folder of hers, or at the top level with null."""

    parent_id: ParentId


class ProjectRead(BaseModel):
    """A project, with what a folder tile shows. The counts are worked out on every read."""

    id: int
    name: str
    parent_id: int | None
    # Patterns in her library (not Recently Deleted) and folders directly inside.
    pattern_count: int
    folder_count: int
    # Checklist steps ticked, and all steps she has not removed. Counted on every read.
    steps_done: int
    steps_total: int
    # She chose "Make available offline"; every device she signs in on downloads it.
    available_offline: bool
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
        folder_count: int,
        steps_done: int = 0,
        steps_total: int = 0,
    ) -> Self:
        return cls(
            id=project.id,
            name=project.name,
            parent_id=project.parent_id,
            pattern_count=pattern_count,
            folder_count=folder_count,
            steps_done=steps_done,
            steps_total=steps_total,
            available_offline=project.available_offline,
            created_at=project.created_at,
            deleted_at=project.deleted_at,
            purge_at=project.purge_at,
        )


class ProjectCrumb(BaseModel):
    """One folder in the breadcrumb above a project."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class ProjectDetailRead(ProjectRead):
    """One project, with the folders above it, outermost first."""

    path: list[ProjectCrumb]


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
    """What deleting a folder did, for the message she sees."""

    project_id: int
    # Folders inside it that went to Recently Deleted with it.
    folder_count: int
    # Titles of the patterns that were in it. Deleting a folder never deletes a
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
    # What the PDF is, so a folder can label its pattern, instructions and so on.
    pattern_kind: PatternKind
    # Her own name for an "other" PDF, or null.
    pattern_kind_name: str | None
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
