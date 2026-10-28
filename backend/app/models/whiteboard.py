from datetime import datetime
from enum import StrEnum

from sqlalchemy import Float, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# Each pattern starts with one whiteboard, its Clips view (AT-3.10).
DEFAULT_WHITEBOARD_NAME = "Clips"


class Whiteboard(Base):
    """A free-form board where she arranges a pattern's clips (AT-3.5).

    For now every pattern has exactly one, made when the pattern is uploaded.
    The product owner wants "as many whiteboards as she needs"; boards are their
    own table so that more per pattern can be added without reshaping anything.
    """

    __tablename__ = "whiteboards"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Ownership comes through the pattern, as for clips.
    pattern_id: Mapped[int] = mapped_column(
        ForeignKey("patterns.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)


class WhiteboardItem(Base):
    """Where one clip sits on one whiteboard, once she has put it there.

    A row means the clip is on the board. A clip with no row waits in the board's
    sidebar until she drags it on (or presses "Add to board"); taking it off the
    board deletes the row. Positions are in board pixels from the top-left corner. Clips
    moved later are drawn on top, so the stacking order is `moved_at`, not a
    stored number.

    `width` is the size she chose, in board pixels; null means its printed size.
    Only the width is stored: the height follows from the clip's own shape.
    """

    __tablename__ = "whiteboard_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    whiteboard_id: Mapped[int] = mapped_column(ForeignKey("whiteboards.id", ondelete="CASCADE"))
    clip_id: Mapped[int] = mapped_column(ForeignKey("clips.id", ondelete="CASCADE"), index=True)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    width: Mapped[float | None] = mapped_column(Float, default=None)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    moved_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    # A clip has one spot per board. This index also serves "items on this board".
    __table_args__ = (UniqueConstraint("whiteboard_id", "clip_id"),)


class WhiteboardSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    NAME = "name"
    NAME_DESC = "-name"
