"""Add clip descriptions and snapshot PDF note origins, preserving existing data."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0019"
down_revision: str | Sequence[str] | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _notes() -> sa.Table:
    """Explicit copy schema so SQLite batch migration retains the notes indexes."""
    return sa.Table(
        "notes", sa.MetaData(),
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=True),
        sa.Column("page_number", sa.Integer(), nullable=False),
        sa.Column("body", sa.String(length=2000), nullable=False),
        sa.Column("is_deleted", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("origin_project_name", sa.String(length=200), nullable=True),
        sa.ForeignKeyConstraint(
            ["pattern_id"], ["patterns.id"], name="fk_notes_pattern_id_patterns", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_notes_project_id_projects", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notes"),
        sa.Index("ix_notes_pattern_id_page_number", "pattern_id", "page_number"),
        sa.Index("ix_notes_project_id", "project_id"),
    )


def upgrade() -> None:
    op.add_column("clips", sa.Column("description", sa.Text(), nullable=False, server_default=""))
    op.add_column("notes", sa.Column("origin_project_name", sa.String(length=200), nullable=True))
    op.execute(
        "UPDATE notes SET origin_project_name = "
        "(SELECT projects.name FROM projects WHERE projects.id = notes.project_id) "
        "WHERE notes.project_id IS NOT NULL"
    )
    with op.batch_alter_table("notes", copy_from=_notes()) as batch:
        batch.drop_constraint("fk_notes_project_id_projects", type_="foreignkey")
        batch.create_foreign_key(
            "fk_notes_project_id_projects", "projects",
            ["project_id"], ["id"], ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("notes", copy_from=_notes()) as batch:
        batch.drop_constraint("fk_notes_project_id_projects", type_="foreignkey")
        batch.create_foreign_key(
            "fk_notes_project_id_projects", "projects",
            ["project_id"], ["id"], ondelete="CASCADE",
        )
    op.drop_column("notes", "origin_project_name")
    op.drop_column("clips", "description")
