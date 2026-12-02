from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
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
    Projects work like folders: one can sit inside another (`parent_id`), and a
    project with no parent is at the top of her Projects.
    """

    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(PROJECT_NAME_MAX_LENGTH))
    legacy_fabric_pending: Mapped[str | None] = mapped_column(Text, default=None)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, default=None
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    # She chose "Make available offline" (Sprint 4 item 7): every device she signs in
    # on downloads every PDF in it and in the folders inside it.
    available_offline: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Set when she deletes the folder: it and the folders inside wait in Recently
    # Deleted for 30 days, as patterns do, then are removed for good.
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)

    @property
    def purge_at(self) -> datetime | None:
        """When it leaves Recently Deleted for good. Worked out, never stored."""
        return None if self.deleted_at is None else self.deleted_at + RECENTLY_DELETED_FOR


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


class ProjectPatternSort(StrEnum):
    """Whitelisted sort keys for the patterns in a project."""

    CREATED_AT = "created_at"
    CREATED_AT_DESC = "-created_at"
    TITLE = "title"
    TITLE_DESC = "-title"
