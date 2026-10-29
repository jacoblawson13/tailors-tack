"""let a project sit inside another, like a folder

Revision ID: 0015
Revises: 0014
Create Date: 2026-10-28

Written by hand to match app/models/project.py; the migration test checks it
against the models.

Adds `projects.parent_id`. Every existing project gets none, so it stays at the
top of her Projects; nothing else changes.

As in 0012 and 0014, `copy_from` describes the projects table instead of
reflecting it, because reflection would also read the users table's expression
index.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _projects(*, nested: bool) -> sa.Table:
    """The projects table before (or after) this migration."""
    columns: list[sa.Column[object] | sa.Constraint | sa.Index] = [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("fabric", sa.String(length=1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_projects"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_projects_owner_id_users", ondelete="CASCADE"
        ),
        sa.Index("ix_projects_owner_id", "owner_id"),
    ]
    if nested:
        columns += [
            sa.Column("parent_id", sa.Integer(), nullable=True),
            sa.ForeignKeyConstraint(
                ["parent_id"],
                ["projects.id"],
                name="fk_projects_parent_id_projects",
                ondelete="CASCADE",
            ),
            sa.Index("ix_projects_parent_id", "parent_id"),
        ]
    return sa.Table("projects", sa.MetaData(), *columns)


def upgrade() -> None:
    with op.batch_alter_table("projects", copy_from=_projects(nested=False)) as batch:
        batch.add_column(sa.Column("parent_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_projects_parent_id_projects"),
            "projects",
            ["parent_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index(op.f("ix_projects_parent_id"), ["parent_id"], unique=False)


def downgrade() -> None:
    # Every project goes back to the top level; none is lost.
    with op.batch_alter_table("projects", copy_from=_projects(nested=True)) as batch:
        batch.drop_index(op.f("ix_projects_parent_id"))
        batch.drop_constraint(op.f("fk_projects_parent_id_projects"), type_="foreignkey")
        batch.drop_column("parent_id")
