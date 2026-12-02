"""remember "Make available offline" on her account (Sprint 4 items 7 and 8)

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-02

Written by hand to match app/models; the migration test checks it against the models.

Adds `patterns.available_offline` and `projects.available_offline`. Every device she
signs in on downloads the PDFs and projects that are on. False for every existing row:
nothing was chosen before this.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0022"
down_revision: str | Sequence[str] | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("patterns", "projects"):
        op.add_column(
            table,
            sa.Column(
                "available_offline", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
        )


def downgrade() -> None:
    for table in ("projects", "patterns"):
        op.drop_column(table, "available_offline")
