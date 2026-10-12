"""add whiteboard item width

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-12

Written to match what autogenerate produces with batch mode (see env.py); the
migration test checks it against the models. Existing items get null, which
means their printed size.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("whiteboard_items") as batch_op:
        batch_op.add_column(sa.Column("width", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("whiteboard_items") as batch_op:
        batch_op.drop_column("width")
