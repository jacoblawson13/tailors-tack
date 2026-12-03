"""remove folders: every project is at the top level (Sprint 4 item 4)

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-02

Written by hand to match app/models/project.py; the migration test checks it
against the models.

Drops `projects.parent_id`, which made a project a folder inside another (0015).
Each folder becomes its own top-level project: it keeps its name, its files with
their sizes, materials and notes, and its `deleted_at`, so a folder in Recently
Deleted shows there on its own and can be restored. A folder inside a project she
made available offline (at any depth) is made available offline itself, so no file
leaves her devices. See DECISIONS.md, 2026-12-02.

As in 0015 and 0016, `copy_from` describes the projects table instead of reflecting
it, because reflection would also read the users table's expression index.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023"
down_revision: str | Sequence[str] | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _projects(*, nested: bool) -> sa.Table:
    """The projects table before (nested) or after this migration."""
    columns: list[sa.Column[object] | sa.Constraint | sa.Index] = [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("legacy_fabric_pending", sa.Text(), nullable=True),
        sa.Column("available_offline", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.PrimaryKeyConstraint("id", name="pk_projects"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_projects_owner_id_users", ondelete="CASCADE"
        ),
        sa.Index("ix_projects_owner_id", "owner_id"),
    ]
    if nested:
        columns += [
            sa.Column("parent_id", sa.Integer(), nullable=True),
            sa.ForeignKeyConstraint(
                ["parent_id"],
                ["projects.id"],
                name="fk_projects_parent_id_projects",
                ondelete="CASCADE",
            ),
            sa.Index("ix_projects_parent_id", "parent_id"),
        ]
    return sa.Table("projects", sa.MetaData(), *columns)


def upgrade() -> None:
    projects = _projects(nested=True)
    # An alias, so the subquery reads the parents rather than correlating to the row updated.
    parents = projects.alias("parents")
    offline_parent = sa.select(parents.c.id).where(parents.c.available_offline.is_(True))
    # One level deeper each pass, until no folder is left to turn on.
    connection = op.get_bind()
    while True:
        result = connection.execute(
            sa.update(projects)
            .where(
                projects.c.available_offline.is_(False), projects.c.parent_id.in_(offline_parent)
            )
            .values(available_offline=True)
        )
        if not result.rowcount:
            break
    with op.batch_alter_table("projects", copy_from=_projects(nested=True)) as batch:
        batch.drop_index(op.f("ix_projects_parent_id"))
        batch.drop_constraint(op.f("fk_projects_parent_id_projects"), type_="foreignkey")
        batch.drop_column("parent_id")


def downgrade() -> None:
    # Every project comes back at the top level; which folder it was in is not kept.
    with op.batch_alter_table("projects", copy_from=_projects(nested=False)) as batch:
        batch.add_column(sa.Column("parent_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_projects_parent_id_projects"),
            "projects",
            ["parent_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index(op.f("ix_projects_parent_id"), ["parent_id"], unique=False)
