"""group files into named patterns ("pattern folders", Sprint 5 feature 1)

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-07

Written by hand to match app/models; the migration test checks it against the models.

Adds `pattern_groups` and a nullable `patterns.group_id`. Every existing file stays
on its own (null): nothing is grouped automatically, so no file can land in the
wrong pattern (Jacob's choice, 2026-12-07).

On SQLite, batch mode rebuilds the patterns table to add the named foreign key.
env.py turns foreign keys off while migrating, so the rebuild deletes nothing that
points at patterns. The migration test checks the partial unique title index
(titles of deleted files can be reused) survives the rebuild.
"""

import warnings
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0026"
down_revision: str | Sequence[str] | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_FK = "fk_patterns_group_id_pattern_groups"


def upgrade() -> None:
    op.create_table(
        "pattern_groups",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_pattern_groups_owner_id_users", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_pattern_groups"),
        sa.UniqueConstraint("owner_id", "name", name="uq_pattern_groups_owner_id_name"),
    )
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Skipped unsupported reflection")
        with op.batch_alter_table("patterns") as batch:
            batch.add_column(sa.Column("group_id", sa.Integer(), nullable=True))
            batch.create_foreign_key(
                _FK, "pattern_groups", ["group_id"], ["id"], ondelete="SET NULL"
            )
    op.create_index("ix_patterns_group_id", "patterns", ["group_id"])


def downgrade() -> None:
    op.drop_index("ix_patterns_group_id", table_name="patterns")
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Skipped unsupported reflection")
        with op.batch_alter_table("patterns") as batch:
            batch.drop_constraint(_FK, type_="foreignkey")
            batch.drop_column("group_id")
    op.drop_table("pattern_groups")
