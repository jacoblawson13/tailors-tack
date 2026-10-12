from datetime import datetime
from enum import StrEnum

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now


class Pattern(Base):
    """One uploaded pattern PDF, owned by exactly one user."""

    __tablename__ = "patterns"

    id: Mapped[int] = mapped_column(primary_key=True)
    # No separate index: the (owner_id, title) unique index below starts with owner_id,
    # so it already serves every "patterns for this owner" query.
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    designer: Mapped[str | None] = mapped_column(String(200), default=None)
    # Random key into the file store. Never shown to clients, never derived from user input.
    file_key: Mapped[str] = mapped_column(String(64), unique=True)
    file_size_bytes: Mapped[int]
    # The name of the file on her device, kept only for display.
    original_filename: Mapped[str] = mapped_column(String(255))
    last_viewed_page: Mapped[int | None] = mapped_column(default=None)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    # Product owner rule: no two patterns with the same title (exact match), per user.
    __table_args__ = (UniqueConstraint("owner_id", "title"),)


class PatternSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    TITLE = "title"
    TITLE_DESC = "-title"
    DESIGNER = "designer"
    DESIGNER_DESC = "-designer"
    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
