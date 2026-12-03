"""a checklist on every project (project lifecycle checklist)

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-03

Written by hand to match app/models; the migration test checks it against the models.

Creates `project_checklist_steps`. Every project that already exists, including one in
Recently Deleted, gets the starter steps, none of them done, so it looks the same as a
project started today. The steps are copied here rather than imported from the app, so
this migration keeps meaning what it meant if the starter list changes later.
"""

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision: str = "0023"
down_revision: str | Sequence[str] | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STARTER_STEPS = (
    "Wash and dry the fabric",
    "Print and tape the pattern",
    "Trace or cut my size",
    "Make a test version",
    "Adjust the fit",
    "Cut the fabric",
    "Sew",
    "Finish seams and hem",
    "Press",
)


def upgrade() -> None:
    steps = op.create_table(
        "project_checklist_steps",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("text", sa.String(length=200), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_project_checklist_steps_project_id", "project_checklist_steps", ["project_id"]
    )
    project_ids = op.get_bind().scalars(sa.text("SELECT id FROM projects ORDER BY id")).all()
    now = datetime.now(UTC)
    rows = [
        {"project_id": project_id, "text": text, "position": position, "created_at": now}
        for project_id in project_ids
        for position, text in enumerate(STARTER_STEPS, start=1)
    ]
    if rows:
        op.bulk_insert(steps, rows)


def downgrade() -> None:
    op.drop_index("ix_project_checklist_steps_project_id", table_name="project_checklist_steps")
    op.drop_table("project_checklist_steps")
