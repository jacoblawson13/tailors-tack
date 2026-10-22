"""create projects, and let a note belong to one

Revision ID: 0012
Revises: 0011
Create Date: 2026-10-22

Written by hand to match app/models/project.py and app/models/note.py; the
migration test checks it against the models.

Existing notes get a null `project_id`, so every note written before projects
existed stays a note about its pattern. On SQLite, adding a foreign key rebuilds
the notes table in batch mode; nothing references notes, and env.py turns
foreign keys off while migrating, so the rebuild deletes nothing. `copy_from`
describes the table instead of reflecting it, because reflection would also read
the users table's expression index, which SQLAlchemy cannot reflect (see 0006).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _notes(*, with_project: bool) -> sa.Table:
    """The notes table as it stands before (or after) this migration."""
    columns: list[sa.Column[object] | sa.Constraint] = [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=False),
        sa.Column("body", sa.String(length=2000), nullable=False),
        sa.Column("is_deleted", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["pattern_id"],
            ["patterns.id"],
            name="fk_notes_pattern_id_patterns",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notes"),
        sa.Index("ix_notes_pattern_id_page_number", "pattern_id", "page_number"),
    ]
    if with_project:
        columns += [
            sa.Column("project_id", sa.Integer(), nullable=True),
            sa.ForeignKeyConstraint(
                ["project_id"],
                ["projects.id"],
                name="fk_notes_project_id_projects",
                ondelete="CASCADE",
            ),
            sa.Index("ix_notes_project_id", "project_id"),
        ]
    return sa.Table("notes", sa.MetaData(), *columns)


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("size", sa.String(length=100), nullable=True),
        sa.Column("fabric", sa.String(length=1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["pattern_id"],
            ["patterns.id"],
            name=op.f("fk_projects_pattern_id_patterns"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_projects")),
    )
    op.create_index(op.f("ix_projects_pattern_id"), "projects", ["pattern_id"], unique=False)

    with op.batch_alter_table("notes", copy_from=_notes(with_project=False)) as batch:
        batch.add_column(sa.Column("project_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_notes_project_id_projects"),
            "projects",
            ["project_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index(op.f("ix_notes_project_id"), ["project_id"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("notes", copy_from=_notes(with_project=True)) as batch:
        batch.drop_index(op.f("ix_notes_project_id"))
        batch.drop_constraint(op.f("fk_notes_project_id_projects"), type_="foreignkey")
        batch.drop_column("project_id")

    op.drop_index(op.f("ix_projects_pattern_id"), table_name="projects")
    op.drop_table("projects")
