"""add Designer Tags to patterns

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The unpublished Designer Tags branch also called its migration 0007.
    # Preserve those databases as well as databases upgraded from main.
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("patterns")}
    if "last_viewed_page" not in columns:
        op.add_column("patterns", sa.Column("last_viewed_page", sa.Integer(), nullable=True))
    if "designer_tags" not in columns:
        op.add_column(
            "patterns",
            sa.Column("designer_tags", sa.JSON(), server_default=sa.text("'[]'"), nullable=False),
        )


def downgrade() -> None:
    op.drop_column("patterns", "designer_tags")
