"""Copy the drawings a clip covers into the clip when it is made.

Clips made before this have no copy and show the PDF alone, as before.
"""

from alembic import op
import sqlalchemy as sa

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "clips",
        sa.Column("strokes_snapshot", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
    )


def downgrade() -> None:
    op.drop_column("clips", "strokes_snapshot")
