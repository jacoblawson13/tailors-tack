"""Preserve project Fabric text as per-pattern notes and keep unfiled associations."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: str | Sequence[str] | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Keep the old Fabric column temporarily while copying existing user data.
    op.add_column("project_patterns", sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("project_patterns", sa.Column("material_notes", sa.Text(), nullable=False, server_default=""))
    op.add_column("projects", sa.Column("legacy_fabric_pending", sa.Text(), nullable=True))
    op.execute(
        "UPDATE project_patterns SET material_notes = COALESCE("
        "(SELECT fabric FROM projects WHERE projects.id = project_patterns.project_id), '') "
        "WHERE COALESCE((SELECT fabric FROM projects WHERE projects.id = project_patterns.project_id), '') <> ''"
    )
    op.execute(
        "UPDATE projects SET legacy_fabric_pending = fabric "
        "WHERE fabric IS NOT NULL AND TRIM(fabric) <> '' AND "
        "NOT EXISTS (SELECT 1 FROM project_patterns WHERE project_patterns.project_id = projects.id)"
    )
    op.drop_column("projects", "fabric")
    op.create_table(
        "project_materials",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("pattern_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Text(), nullable=True),
        sa.Column("unit", sa.Text(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id", "pattern_id"],
            ["project_patterns.project_id", "project_patterns.pattern_id"],
            ondelete="CASCADE",
        ),
    )


def downgrade() -> None:
    # The richer structured materials cannot be represented by legacy Fabric.
    # Preserve free-text notes where possible, but downgrade is intentionally lossy.
    op.add_column("projects", sa.Column("fabric", sa.String(length=1000), nullable=True))
    op.execute("UPDATE projects SET fabric = legacy_fabric_pending")
    op.execute(
        "UPDATE projects SET fabric = (SELECT material_notes FROM project_patterns "
        "WHERE project_patterns.project_id = projects.id ORDER BY created_at LIMIT 1) "
        "WHERE fabric IS NULL"
    )
    op.drop_table("project_materials")
    op.drop_column("project_patterns", "material_notes")
    op.drop_column("project_patterns", "active")
    op.drop_column("projects", "legacy_fabric_pending")
