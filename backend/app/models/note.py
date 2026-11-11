from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# A guess pending product owner review: room for a few paragraphs about a step.
NOTE_BODY_MAX_LENGTH = 2000


class Note(Base):
    """A typed note about one page of a pattern, read in the notes sidebar.

    Tied to a page, not to a spot on it: the product owner wants typed notes in a
    sidebar, not as markers over the PDF (see DECISIONS.md).
    """

    __tablename__ = "notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern: a note belongs to whoever owns its pattern.
    pattern_id: Mapped[int] = mapped_column(ForeignKey("patterns.id", ondelete="CASCADE"))
    # The originating project may be deleted, but PDF notes and their origin
    # names must survive. Existing legacy notes can have no project origin.
    project_id: Mapped[int | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), default=None, index=True
    )
    origin_project_name: Mapped[str | None] = mapped_column(String(200), default=None)
    page_number: Mapped[int] = mapped_column(Integer)
    body: Mapped[str] = mapped_column(String(NOTE_BODY_MAX_LENGTH))
    # Soft delete (constitution): a deleted note disappears everywhere but the row stays.
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    # The sidebar reads one page of one pattern at a time.
    __table_args__ = (Index("ix_notes_pattern_id_page_number", "pattern_id", "page_number"),)


class NoteSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    PAGE = "page_number"
    PAGE_DESC = "-page_number"
