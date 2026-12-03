"""Associate each clip with an optional filed project; preserve existing clips.

Revision ID: 0025
Revises: 0024
"""

import warnings
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025"
down_revision: str | Sequence[str] | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # SQLite batch-rebuilds the clips table to retain the named FK.
    # With foreign_keys=ON, dropping the old table cascades whiteboard_items.
    # Preserve those historical records even though their UI is retired.
    sqlite = op.get_bind().dialect.name == "sqlite"
    if sqlite:
        op.execute("CREATE TEMP TABLE _clip_board_backup AS SELECT * FROM whiteboard_items")
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Skipped unsupported reflection of expression-based index")
        with op.batch_alter_table("clips") as batch:
            batch.add_column(sa.Column("project_id", sa.Integer(), nullable=True))
            batch.create_foreign_key(
                "fk_clips_project_id_projects", "projects", ["project_id"], ["id"],
                ondelete="SET NULL",
            )
    if sqlite:
        op.execute("INSERT OR IGNORE INTO whiteboard_items SELECT * FROM _clip_board_backup")
        op.execute("DROP TABLE _clip_board_backup")
    op.create_index("ix_clips_project_id", "clips", ["project_id"])


def downgrade() -> None:
    sqlite = op.get_bind().dialect.name == "sqlite"
    if sqlite:
        op.execute("CREATE TEMP TABLE _clip_board_backup AS SELECT * FROM whiteboard_items")
    op.drop_index("ix_clips_project_id", table_name="clips")
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Skipped unsupported reflection of expression-based index")
        with op.batch_alter_table("clips") as batch:
            batch.drop_column("project_id")
    if sqlite:
        op.execute("INSERT OR IGNORE INTO whiteboard_items SELECT * FROM _clip_board_backup")
        op.execute("DROP TABLE _clip_board_backup")
