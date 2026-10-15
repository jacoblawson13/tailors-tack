"""create strokes

Revision ID: 0009
Revises: 0008
Create Date: 2026-10-15

Written by hand to match app/models/stroke.py, with plain sa.DateTime(timezone=True)
instead of the Python-side UTCDateTime type (see 0001).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "strokes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=False),
        sa.Column("points", sa.JSON(), nullable=False),
        sa.Column("color", sa.String(length=7), nullable=False),
        sa.Column("width", sa.Float(), nullable=False),
        sa.Column("is_deleted", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["pattern_id"],
            ["patterns.id"],
            name=op.f("fk_strokes_pattern_id_patterns"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_strokes")),
    )
    op.create_index(
        "ix_strokes_pattern_id_page_number", "strokes", ["pattern_id", "page_number"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_strokes_pattern_id_page_number", table_name="strokes")
    op.drop_table("strokes")
