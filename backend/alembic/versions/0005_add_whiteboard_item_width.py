"""add whiteboard item width

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-12

Written by hand; the migration test checks it against the models. Plain
add_column and drop_column, not batch mode: SQLite 3.35+ alters the table in
place, and a batch copy would reflect every related table, including the
expression index on users that SQLAlchemy can't reflect. Existing items get
null, which means their printed size.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("whiteboard_items", sa.Column("width", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("whiteboard_items", "width")
