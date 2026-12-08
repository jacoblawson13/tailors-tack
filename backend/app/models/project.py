from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.pattern import RECENTLY_DELETED_FOR, Pattern
from app.models.types import UTCDateTime, utc_now

# Guesses pending product owner review (see DECISIONS.md, backlog item 7).
PROJECT_NAME_MAX_LENGTH = 200
PROJECT_SIZE_MAX_LENGTH = 100
PROJECT_FABRIC_MAX_LENGTH = 1000  # Legacy-only migration source


class Project(Base):
    """A named sewing project containing independently planned patterns.

    A project can use several of her patterns (a bodice and a skirt), and a
    pattern can be filed under several projects; `ProjectPattern` links them.
    Projects do not nest: folders were removed in Sprint 4 (item 4).
    """

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(PROJECT_NAME_MAX_LENGTH))
    legacy_fabric_pending: Mapped[str | None] = mapped_column(Text, default=None)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    # She chose "Make available offline" (Sprint 4 item 7): every device she signs in
    # on downloads every PDF in it.
    available_offline: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Set when she deletes the project: it waits in Recently Deleted for 30 days,
    # as patterns do, then is removed for good.
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)
    # Sprint 5 feature 2. What she sold the finished make for, in cents so money is
    # never a float. Optional: not every make is sold.
    sale_price_cents: Mapped[int | None] = mapped_column(Integer, default=None)
    # The calendar day she finished it. A day she picks, not a moment, so a plain
    # date (no time zone). Set only while the project is complete.
    completed_on: Mapped[date | None] = mapped_column(Date, default=None)

    photos: Mapped[list["ProjectPhoto"]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ProjectPhoto.id",
    )

    @property
    def is_complete(self) -> bool:
        """Complete means she marked it complete, which records the day. Worked out,
        never stored."""
        return self.completed_on is not None

    @property
    def purge_at(self) -> datetime | None:
        """When it leaves Recently Deleted for good. Worked out, never stored."""
        return None if self.deleted_at is None else self.deleted_at + RECENTLY_DELETED_FOR


class ProjectPhoto(Base):
    """A photo of the finished make (Sprint 5 feature 2). Stored as a JPEG."""

    __tablename__ = "project_photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    # The file store's random key for the JPEG bytes.
    storage_key: Mapped[str] = mapped_column(String(64))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    size_bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    project: Mapped[Project] = relationship(back_populates="photos")


class ProjectPattern(Base):
    """One pattern filed under one project, with the size she cut it in.

    Size lives here, not on the project, because the patterns in one project
    can be cut in different sizes. It is free text, because sizing differs
    between designers ("12", "M", "Bust 38").
    """

    __tablename__ = "project_patterns"

    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    pattern_id: Mapped[int] = mapped_column(
        ForeignKey("patterns.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    size: Mapped[str | None] = mapped_column(String(PROJECT_SIZE_MAX_LENGTH), default=None)
    # Unfiling does not destroy the size, notes, or materials for this pair.
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    material_notes: Mapped[str] = mapped_column(Text, default="", server_default=text("''"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    materials: Mapped[list["ProjectMaterial"]] = relationship(
        back_populates="filed", cascade="all, delete-orphan", order_by="ProjectMaterial.position"
    )

    project: Mapped[Project] = relationship(lazy="joined")
    pattern: Mapped[Pattern] = relationship(lazy="joined")


class ProjectMaterial(Base):
    """Ordered material for a specific PDF within a specific project."""

    __tablename__ = "project_materials"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int]
    pattern_id: Mapped[int]
    name: Mapped[str] = mapped_column(Text)
    quantity: Mapped[str | None] = mapped_column(Text)
    unit: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)

    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "pattern_id"],
            ["project_patterns.project_id", "project_patterns.pattern_id"],
            ondelete="CASCADE",
        ),
    )
    filed: Mapped[ProjectPattern] = relationship(back_populates="materials")


class ProjectSort(StrEnum):
    """Whitelisted sort keys. A leading '-' means descending."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    NAME = "name"
    NAME_DESC = "-name"
    DELETED_AT = "deleted_at"
    DELETED_AT_DESC = "-deleted_at"


class ProjectStatus(StrEnum):
    """The Projects page filter. Worked out from `completed_on`, never stored."""

    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


# Sprint 5 feature 2 limits. Guesses, recorded in DECISIONS.md.
MAX_PHOTOS_PER_PROJECT = 20
MAX_SALE_PRICE_CENTS = 100_000_000  # $1,000,000.00


class ProjectPatternSort(StrEnum):
    """Whitelisted sort keys for the patterns in a project."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    TITLE = "title"
    TITLE_DESC = "-title"
