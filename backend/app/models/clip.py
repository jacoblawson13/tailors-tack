from datetime import datetime
from enum import StrEnum
from typing import TypedDict

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now


class SnapshotLine(TypedDict):
    """A copy of one drawn line, as it was when a clip was made (see `Clip.strokes_snapshot`)."""

    # [[x, y], ...] as fractions of the whole page, like a stroke's points.
    points: list[list[float]]
    color: str
    width: float


class Clip(Base):
    """A rectangle cut from one page of a pattern, like a laptop snipping tool.

    Only the rectangle is stored, not an image: the picture is drawn from the
    pattern's PDF whenever it is shown, so it can never drift from the source.
    The rectangle is in fractions of the page (0 to 1, from the top-left corner),
    so it means the same thing at any zoom level or screen size.

    The drawings are the exception: the lines that crossed the box when the clip
    was made are copied into `strokes_snapshot`, so later drawing or erasing on
    the page does not change the clip (product decision, see DECISIONS.md).
    """

    __tablename__ = "clips"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern: a clip belongs to whoever owns its pattern.
    pattern_id: Mapped[int] = mapped_column(
        ForeignKey("patterns.id", ondelete="CASCADE"), index=True
    )
    project_id: Mapped[int | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), index=True, default=None
    )
    page_number: Mapped[int] = mapped_column(Integer)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    width: Mapped[float] = mapped_column(Float)
    height: Mapped[float] = mapped_column(Float)
    # Untitled clips are allowed (AT-3.3).
    title: Mapped[str | None] = mapped_column(String(200), default=None)
    description: Mapped[str] = mapped_column(Text, default="", server_default=text("''"))
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    # A stored snapshot, not a derived value: the lines on the page that crossed the
    # box at the moment the clip was made, in drawing order. Clips made before
    # snapshots existed have none.
    strokes_snapshot: Mapped[list[SnapshotLine]] = mapped_column(
        JSON, default=list, server_default=text("'[]'")
    )
    # Soft delete (constitution): a deleted clip disappears everywhere but the row stays.
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)


class ClipSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    TITLE = "title"
    TITLE_DESC = "-title"
    PAGE = "page_number"
    PAGE_DESC = "-page_number"
