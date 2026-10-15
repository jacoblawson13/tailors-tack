from datetime import datetime
from enum import StrEnum

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# Our guesses, pending product owner review (see DECISIONS.md, markup Step 1).
# A long, slow Apple Pencil line sends about 240 points a second.
STROKE_MAX_POINTS = 10_000
# Line thickness as a fraction of the page's width, so it scales with zoom.
STROKE_MIN_WIDTH = 0.0005
STROKE_MAX_WIDTH = 0.05


class Stroke(Base):
    """One pen line drawn on one page of a pattern (AT-5.6).

    Drawings are a layer over the page: the uploaded PDF is never changed.
    Every point is a fraction of the page's width and height (0 to 1, from the
    top-left corner), like a clip's box, so the line stays in the same place at
    any zoom level and on any screen (AT-5.7).
    """

    __tablename__ = "strokes"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern: a stroke belongs to whoever owns its pattern.
    pattern_id: Mapped[int] = mapped_column(ForeignKey("patterns.id", ondelete="CASCADE"))
    page_number: Mapped[int] = mapped_column(Integer)
    # [[x, y], ...] in drawing order.
    points: Mapped[list[list[float]]] = mapped_column(JSON)
    # Lowercase "#rrggbb".
    color: Mapped[str] = mapped_column(String(7))
    width: Mapped[float] = mapped_column(Float)
    # Soft delete (constitution): erasing hides the line; undo can bring it back.
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    # The viewer reads one page of one pattern at a time.
    __table_args__ = (Index("ix_strokes_pattern_id_page_number", "pattern_id", "page_number"),)


class StrokeSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
