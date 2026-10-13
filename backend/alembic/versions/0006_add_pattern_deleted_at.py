"""add pattern deleted_at (Recently Deleted)

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-13

Written by hand; the migration test checks it against the models.

Adds `deleted_at`, and swaps the (owner_id, title) unique constraint for a unique
index over patterns still in her library, so a deleted pattern's title can be
used again. SQLite cannot drop a table constraint, so the table is rebuilt in
batch mode. `copy_from` describes the table here instead of reflecting it, since
reflection would also read the users table's expression index, which SQLAlchemy
cannot reflect (see 0005). env.py turns SQLite's foreign keys off while migrating,
so rebuilding patterns does not cascade-delete its clips and whiteboards.

Downgrade fails if two patterns of one user now share a title (one of them
deleted). Remove or rename one first.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ACTIVE_ONLY = sa.text("deleted_at IS NULL")


def _patterns(*, with_deleted_at: bool, with_title_constraint: bool) -> sa.Table:
    """The patterns table as it stands at one point in this migration."""
    columns: list[sa.Column[object] | sa.Constraint] = [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("designer", sa.String(length=200), nullable=True),
        sa.Column("file_key", sa.String(length=64), nullable=False),
        sa.Column("file_size_bytes", sa.Integer(), nullable=False),
        sa.Column("original_filename", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name="fk_patterns_owner_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_patterns"),
        sa.UniqueConstraint("file_key", name="uq_patterns_file_key"),
    ]
    if with_deleted_at:
        columns.append(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    if with_title_constraint:
        columns.append(
            sa.UniqueConstraint("owner_id", "title", name="uq_patterns_owner_id_title")
        )
    return sa.Table("patterns", sa.MetaData(), *columns)


def upgrade() -> None:
    op.add_column("patterns", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    with op.batch_alter_table(
        "patterns", copy_from=_patterns(with_deleted_at=True, with_title_constraint=True)
    ) as batch:
        batch.drop_constraint("uq_patterns_owner_id_title", type_="unique")
    op.create_index(
        "uq_patterns_owner_id_title_active",
        "patterns",
        ["owner_id", "title"],
        unique=True,
        sqlite_where=ACTIVE_ONLY,
        postgresql_where=ACTIVE_ONLY,
    )


def downgrade() -> None:
    op.drop_index("uq_patterns_owner_id_title_active", table_name="patterns")
    with op.batch_alter_table(
        "patterns", copy_from=_patterns(with_deleted_at=True, with_title_constraint=False)
    ) as batch:
        batch.drop_column("deleted_at")
        batch.create_unique_constraint("uq_patterns_owner_id_title", ["owner_id", "title"])
