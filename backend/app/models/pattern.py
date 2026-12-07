import hashlib
from datetime import datetime, timedelta
from enum import StrEnum

from sqlalchemy import JSON, Boolean, ForeignKey, Index, String, false, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.pattern_group import PatternGroup
from app.models.types import UTCDateTime, utc_now

# Team rule (2026-10-13): a deleted pattern waits in Recently Deleted this long,
# then it is gone for good.
RECENTLY_DELETED_DAYS = 30
RECENTLY_DELETED_FOR = timedelta(days=RECENTLY_DELETED_DAYS)

# A type she names herself ("Fabric chart"). Our guess, pending product owner review.
KIND_NAME_MAX_LENGTH = 50


class PatternKind(StrEnum):
    """What an uploaded PDF is. One make often needs several (product owner,
    2026-10-29): the pattern, its instructions, sometimes a projector file."""

    PATTERN = "pattern"
    INSTRUCTIONS = "instructions"
    PROJECTOR_FILE = "projector_file"
    OTHER = "other"


class Pattern(Base):
    """One uploaded PDF in her library, owned by exactly one user.

    Most are sewing patterns; `kind` says when one is instructions, a projector
    file or something else. The table keeps its name: every route, migration and
    client already calls these patterns.
    """

    __tablename__ = "patterns"

    id: Mapped[int] = mapped_column(primary_key=True)
    # No separate index: the (owner_id, title) unique index below starts with owner_id,
    # so it already serves every "patterns for this owner" query in her library.
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    designer: Mapped[str | None] = mapped_column(String(200), default=None)
    designer_tags: Mapped[list[str]] = mapped_column(
        JSON, default=list, server_default=text("'[]'")
    )
    # Stored as its lowercase value. Every PDF uploaded before this column was a pattern.
    kind: Mapped[PatternKind] = mapped_column(
        String(20), default=PatternKind.PATTERN, server_default=text("'pattern'")
    )
    # Her own name for an "other" PDF, such as "Fabric chart". Always null for the
    # other kinds. Names she has used are offered again (see list_kind_names).
    kind_name: Mapped[str | None] = mapped_column(String(KIND_NAME_MAX_LENGTH), default=None)
    # Random key into the file store. Never shown to clients, never derived from user input.
    file_key: Mapped[str] = mapped_column(String(64), unique=True)
    file_size_bytes: Mapped[int]
    # The name of the file on her device, kept only for display.
    original_filename: Mapped[str] = mapped_column(String(255))
    last_viewed_page: Mapped[int | None] = mapped_column(default=None)
    # She chose "Make available offline" (Sprint 4 item 8). Kept on her account, not
    # the device, so every device she signs in on downloads it.
    available_offline: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    # Set when she deletes it. Null means it is in her library. Whether it is still
    # in Recently Deleted, and when it goes for good, are worked out from this.
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)
    # The pattern folder it belongs to, such as "Fall Dress" (Sprint 5). Null for a
    # file on its own. A file sits in at most one folder.
    group_id: Mapped[int | None] = mapped_column(
        ForeignKey("pattern_groups.id", ondelete="SET NULL"), default=None, index=True
    )
    group: Mapped[PatternGroup | None] = relationship(lazy="joined")

    # Product owner rule: no two patterns with the same title (exact match), per user.
    # Only patterns in her library count, so a deleted title can be used again.
    __table_args__ = (
        Index(
            "uq_patterns_owner_id_title_active",
            "owner_id",
            "title",
            unique=True,
            sqlite_where=text("deleted_at IS NULL"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    @property
    def file_revision(self) -> str:
        """An opaque, non-secret change token for the immutable PDF Blob."""
        return hashlib.sha256(self.file_key.encode("utf-8")).hexdigest()

    @property
    def group_name(self) -> str | None:
        return None if self.group is None else self.group.name

    @property
    def purge_at(self) -> datetime | None:
        """When a deleted pattern is removed for good. Derived, never stored."""
        return None if self.deleted_at is None else self.deleted_at + RECENTLY_DELETED_FOR


class PatternSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    TITLE = "title"
    TITLE_DESC = "-title"
    DESIGNER = "designer"
    DESIGNER_DESC = "-designer"
    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    DELETED_AT = "deleted_at"
    DELETED_AT_DESC = "-deleted_at"
