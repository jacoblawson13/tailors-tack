from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# Guesses pending product owner review (see DECISIONS.md, backlog item 7).
PROJECT_NAME_MAX_LENGTH = 200
PROJECT_SIZE_MAX_LENGTH = 100
PROJECT_FABRIC_MAX_LENGTH = 1000


class Project(Base):
    """One time she makes a pattern: which size she cut and which fabric she used.

    A pattern can have any number of projects (AT-7.2). Size and fabric are free
    text, because sizing differs between designers ("12", "M", "Bust 38").
    """

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern, as for clips and notes.
    pattern_id: Mapped[int] = mapped_column(
        ForeignKey("patterns.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(PROJECT_NAME_MAX_LENGTH))
    size: Mapped[str | None] = mapped_column(String(PROJECT_SIZE_MAX_LENGTH), default=None)
    fabric: Mapped[str | None] = mapped_column(String(PROJECT_FABRIC_MAX_LENGTH), default=None)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)


class ProjectSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    NAME = "name"
    NAME_DESC = "-name"
