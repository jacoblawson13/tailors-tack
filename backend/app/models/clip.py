from datetime import datetime
from enum import StrEnum

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now


class Clip(Base):
    """A rectangle cut from one page of a pattern, like a laptop snipping tool.

    The rectangle and a snapshot of its annotations are stored, not an image.
    The background is drawn from the source PDF whenever the clip is shown.
    The rectangle is in fractions of the page (0 to 1, from the top-left corner),
    so it means the same thing at any zoom level or screen size.
    """

    __tablename__ = "clips"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern: a clip belongs to whoever owns its pattern.
    pattern_id: Mapped[int] = mapped_column(
        ForeignKey("patterns.id", ondelete="CASCADE"), index=True
    )
    page_number: Mapped[int] = mapped_column(Integer)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    width: Mapped[float] = mapped_column(Float)
    height: Mapped[float] = mapped_column(Float)
    # Untitled clips are allowed (AT-3.3).
    title: Mapped[str | None] = mapped_column(String(200), default=None)
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    # Immutable snapshot of the saved strokes that touch this rectangle. The PDF is unchanged.
    annotation_strokes: Mapped[list[dict[str, object]]] = mapped_column(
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
