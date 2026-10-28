"""let a project hold several patterns, and a pattern sit in several projects

Revision ID: 0014
Revises: 0013
Create Date: 2026-10-28

Written by hand to match app/models/project.py; the migration test checks it
against the models.

Before this, a project was one make of one pattern (`projects.pattern_id`, with
its size). Now a project belongs to its owner, and `project_patterns` files
patterns under it, each with the size she cut. Every existing project becomes
a project holding just its old pattern, at its old size, so nothing is lost and
every project note still sits on a pattern of its project.

Downgrading cannot keep a project that holds several patterns: it keeps the
pattern filed first, drops projects that hold none, and turns every project note
not on that pattern into a note about its own pattern, so no note text is lost.

As in 0012, `copy_from` describes the projects table instead of reflecting it,
because reflection would also read the users table's expression index.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | Sequence[str] | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _projects(*, per_pattern: bool, with_owner: bool) -> sa.Table:
    """The projects table at a point in this migration."""
    columns: list[sa.Column[object] | sa.Constraint] = [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("fabric", sa.String(length=1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_projects"),
    ]
    if per_pattern:
        columns += [
            sa.Column("pattern_id", sa.Integer(), nullable=False),
            sa.Column("size", sa.String(length=100), nullable=True),
            sa.ForeignKeyConstraint(
                ["pattern_id"],
                ["patterns.id"],
                name="fk_projects_pattern_id_patterns",
                ondelete="CASCADE",
            ),
            sa.Index("ix_projects_pattern_id", "pattern_id"),
        ]
    if with_owner:
        columns += [
            sa.Column("owner_id", sa.Integer(), nullable=False),
            sa.ForeignKeyConstraint(
                ["owner_id"],
                ["users.id"],
                name="fk_projects_owner_id_users",
                ondelete="CASCADE",
            ),
            sa.Index("ix_projects_owner_id", "owner_id"),
        ]
    return sa.Table("projects", sa.MetaData(), *columns)


def upgrade() -> None:
    op.create_table(
        "project_patterns",
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("size", sa.String(length=100), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name=op.f("fk_project_patterns_project_id_projects"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["pattern_id"],
            ["patterns.id"],
            name=op.f("fk_project_patterns_pattern_id_patterns"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("project_id", "pattern_id", name=op.f("pk_project_patterns")),
    )
    op.create_index(
        op.f("ix_project_patterns_pattern_id"), "project_patterns", ["pattern_id"], unique=False
    )
    op.execute(
        "INSERT INTO project_patterns (project_id, pattern_id, size, created_at) "
        "SELECT id, pattern_id, size, created_at FROM projects"
    )

    # Nullable first, so existing rows can be given their pattern's owner.
    with op.batch_alter_table(
        "projects", copy_from=_projects(per_pattern=True, with_owner=False)
    ) as batch:
        batch.add_column(sa.Column("owner_id", sa.Integer(), nullable=True))
    op.execute(
        "UPDATE projects SET owner_id = "
        "(SELECT patterns.owner_id FROM patterns WHERE patterns.id = projects.pattern_id)"
    )

    before = _projects(per_pattern=True, with_owner=False)
    before.append_column(sa.Column("owner_id", sa.Integer(), nullable=True))
    with op.batch_alter_table("projects", copy_from=before) as batch:
        batch.alter_column("owner_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key(
            op.f("fk_projects_owner_id_users"), "users", ["owner_id"], ["id"], ondelete="CASCADE"
        )
        batch.create_index(op.f("ix_projects_owner_id"), ["owner_id"], unique=False)
        batch.drop_index(op.f("ix_projects_pattern_id"))
        batch.drop_constraint(op.f("fk_projects_pattern_id_patterns"), type_="foreignkey")
        batch.drop_column("pattern_id")
        batch.drop_column("size")


def downgrade() -> None:
    with op.batch_alter_table(
        "projects", copy_from=_projects(per_pattern=False, with_owner=True)
    ) as batch:
        batch.add_column(sa.Column("pattern_id", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("size", sa.String(length=100), nullable=True))

    first_filed = (
        "SELECT project_patterns.{column} FROM project_patterns "
        "WHERE project_patterns.project_id = projects.id "
        "ORDER BY project_patterns.created_at, project_patterns.pattern_id LIMIT 1"
    )
    op.execute(
        f"UPDATE projects SET pattern_id = ({first_filed.format(column='pattern_id')}), "
        f"size = ({first_filed.format(column='size')})"
    )
    # Before any project goes: on PostgreSQL, deleting one would cascade to its notes.
    op.execute(
        "UPDATE notes SET project_id = NULL WHERE project_id IS NOT NULL AND NOT EXISTS "
        "(SELECT 1 FROM projects WHERE projects.id = notes.project_id "
        "AND projects.pattern_id = notes.pattern_id)"
    )
    op.execute("DELETE FROM projects WHERE pattern_id IS NULL")

    after = _projects(per_pattern=False, with_owner=True)
    after.append_column(sa.Column("pattern_id", sa.Integer(), nullable=True))
    after.append_column(sa.Column("size", sa.String(length=100), nullable=True))
    with op.batch_alter_table("projects", copy_from=after) as batch:
        batch.alter_column("pattern_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key(
            op.f("fk_projects_pattern_id_patterns"),
            "patterns",
            ["pattern_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index(op.f("ix_projects_pattern_id"), ["pattern_id"], unique=False)
        batch.drop_index(op.f("ix_projects_owner_id"))
        batch.drop_constraint(op.f("fk_projects_owner_id_users"), type_="foreignkey")
        batch.drop_column("owner_id")

    op.drop_index(op.f("ix_project_patterns_pattern_id"), table_name="project_patterns")
    op.drop_table("project_patterns")
