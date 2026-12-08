"""finished projects: sale price, completion date, photos (Sprint 5 feature 2)

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-08

Written by hand to match app/models; the migration test checks it against the models.

Adds two nullable columns to `projects` (every existing project stays in progress,
with no price) and a `project_photos` table. Plain `add_column` works on SQLite
because neither new column has a constraint.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0027"
down_revision: str | Sequence[str] | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("sale_price_cents", sa.Integer(), nullable=True))
    op.add_column("projects", sa.Column("completed_on", sa.Date(), nullable=True))
    op.create_table(
        "project_photos",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("storage_key", sa.String(length=64), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_photos_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_project_photos"),
    )
    op.create_index("ix_project_photos_project_id", "project_photos", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_project_photos_project_id", table_name="project_photos")
    op.drop_table("project_photos")
    op.drop_column("projects", "completed_on")
    op.drop_column("projects", "sale_price_cents")
