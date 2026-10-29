"""say what each uploaded PDF is: pattern, instructions, projector file or other

Revision ID: 0017
Revises: 0016
Create Date: 2026-10-29

Written by hand to match app/models/pattern.py; the migration test checks it
against the models.

Adds `patterns.kind`. Every PDF uploaded before now was uploaded as a pattern,
so existing rows get "pattern" from the server default.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "patterns",
        sa.Column("kind", sa.String(length=20), server_default=sa.text("'pattern'"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("patterns", "kind")
