from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models.checklist_step import CHECKLIST_STEP_MAX_LENGTH

StepText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=CHECKLIST_STEP_MAX_LENGTH),
    Field(examples=["Cut the fabric"]),
]


class ChecklistStepCreate(BaseModel):
    """A new step, added at the end of the checklist."""

    model_config = ConfigDict(extra="forbid")

    text: StepText


class ChecklistStepUpdate(BaseModel):
    """Rename a step. Ticking and moving are their own requests."""

    model_config = ConfigDict(extra="forbid")

    text: StepText


class ChecklistStepMove(BaseModel):
    """Where the step should go: 1 is first. A number past the end puts it last."""

    model_config = ConfigDict(extra="forbid")

    position: Annotated[int, Field(ge=1)]


class ChecklistStepRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    text: str
    position: int
    # `done` is worked out from `done_at`, never stored.
    done: bool
    done_at: datetime | None
    created_at: datetime
