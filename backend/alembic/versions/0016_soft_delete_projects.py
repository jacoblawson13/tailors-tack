"""let a project folder be deleted into Recently Deleted

Revision ID: 0016
Revises: 0015
Create Date: 2026-10-28

Written by hand to match app/models/project.py; the migration test checks it
against the models.

Adds `projects.deleted_at`. Every existing project gets none, so nothing is
deleted. Adding a nullable column needs no table rebuild on SQLite; dropping it
does, and as in 0015 `copy_from` describes the table instead of reflecting it,
because reflection would also read the users table's expression index.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | Sequence[str] | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _projects() -> sa.Table:
    """The projects table after this migration."""
    return sa.Table(
        "projects",
        sa.MetaData(),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("fabric", sa.String(length=1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_projects"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_projects_owner_id_users", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["parent_id"],
            ["projects.id"],
            name="fk_projects_parent_id_projects",
            ondelete="CASCADE",
        ),
        sa.Index("ix_projects_owner_id", "owner_id"),
        sa.Index("ix_projects_parent_id", "parent_id"),
    )


def upgrade() -> None:
    op.add_column("projects", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    # Projects in Recently Deleted have no way to show without the column, so they
    # go for good now rather than coming back as if never deleted.
    op.execute("DELETE FROM projects WHERE deleted_at IS NOT NULL")
    with op.batch_alter_table("projects", copy_from=_projects()) as batch:
        batch.drop_column("deleted_at")
