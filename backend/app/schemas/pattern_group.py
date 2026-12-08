from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.models.pattern import PatternKind
from app.models.pattern_group import GROUP_NAME_MAX_LENGTH
from app.repositories.pattern_group_repository import GroupSummary
from app.schemas.project import ProjectSize

GroupName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=GROUP_NAME_MAX_LENGTH)
]
# One request can name at most a page of files, matching the largest list page.
PatternIds = Annotated[list[Annotated[int, Field(ge=1)]], Field(min_length=1, max_length=100)]


class PatternGroupRead(BaseModel):
    """A pattern folder, such as "Fall Dress", and what is worked out from its files."""

    id: int
    name: str
    created_at: datetime
    # Files in her library (Recently Deleted ones are not counted). Derived.
    file_count: int
    # The kinds of its files, each once, so a card can show "Pattern, Instructions".
    kinds: list[PatternKind]
    # The file whose first page is the folder's preview: its first Pattern file,
    # else its first file. Derived; None only for a folder with no files.
    cover_pattern_id: int | None

    @classmethod
    def from_summary(cls, summary: GroupSummary) -> "PatternGroupRead":
        return cls(
            id=summary.group.id,
            name=summary.group.name,
            created_at=summary.group.created_at,
            file_count=summary.file_count,
            kinds=summary.kinds,
            cover_pattern_id=summary.cover_pattern_id,
        )


class PatternGroupCreate(BaseModel):
    """Group files she already has into a new pattern folder."""

    name: Annotated[GroupName, Field(examples=["Fall Dress"])]
    pattern_ids: PatternIds


class PatternGroupUpdate(BaseModel):
    name: Annotated[GroupName, Field(examples=["Fall Dress"])]


class PatternGroupFilesAdd(BaseModel):
    """Files to move into the folder, from another folder or from on their own."""

    pattern_ids: PatternIds


class PatternGroupDeleteRead(BaseModel):
    """What deleting a folder did, for the message she sees."""

    group_id: int
    # Titles of the files moved to Recently Deleted.
    deleted_titles: list[str]


class ProjectGroupFile(BaseModel):
    """Add a pattern folder to a project: all its files are filed there."""

    group_id: Annotated[int, Field(ge=1)]
    size: Annotated[ProjectSize, Field(examples=["12"])] = None
