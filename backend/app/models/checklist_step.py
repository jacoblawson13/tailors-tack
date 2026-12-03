from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# A guess pending product owner review (DECISIONS.md, follow-up 48).
CHECKLIST_STEP_MAX_LENGTH = 200


class ChecklistStep(Base):
    """One line on a project's checklist, such as "Cut the fabric".

    Ownership comes through the project. Whether a step is done is `done_at`
    being set, so there is no separate flag that could disagree with it.
    """

    __tablename__ = "project_checklist_steps"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(String(CHECKLIST_STEP_MAX_LENGTH))
    # 1-based order among the steps she has not removed.
    position: Mapped[int] = mapped_column(Integer)
    done_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)
    # Soft delete (constitution): a removed step disappears but the row stays.
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    __table_args__ = (Index("ix_project_checklist_steps_project_id", "project_id"),)

    @property
    def done(self) -> bool:
        """Worked out from `done_at`, never stored."""
        return self.done_at is not None


class ChecklistStepSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    POSITION = "position"
    POSITION_DESC = "-position"
    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
