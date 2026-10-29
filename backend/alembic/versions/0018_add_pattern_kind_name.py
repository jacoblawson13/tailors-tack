"""let an "other" PDF carry her own type name

Revision ID: 0018
Revises: 0017
Create Date: 2026-10-29

Written by hand to match app/models/pattern.py; the migration test checks it
against the models.

Adds `patterns.kind_name`, her own name for an "other" PDF such as "Fabric
chart". Null for every existing row, which keeps showing as plain "Other".
Kept apart from 0017 because databases that already ran 0017 would skip it.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | Sequence[str] | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("patterns", sa.Column("kind_name", sa.String(length=50), nullable=True))


def downgrade() -> None:
    op.drop_column("patterns", "kind_name")
