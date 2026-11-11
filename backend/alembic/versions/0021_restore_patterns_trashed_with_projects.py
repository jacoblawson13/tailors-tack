"""Bring back PDFs that an older project delete sent to Recently Deleted (backlog item 11).

Before backlog item 11, deleting a project moved every PDF that was only in it to
Recently Deleted, giving the PDF exactly the same `deleted_at` as the project in
the same transaction. Deleting a project no longer deletes PDFs, and Franklin
chose (2026-11-11) to return those PDFs to the library too. A PDF is restored when:

- it is still in Recently Deleted (its 30 days are not up), and
- it is filed under one of its owner's projects whose `deleted_at` is exactly its own.

A PDF she deleted herself has its own `deleted_at`, so it is not matched. A PDF whose
title is now used by another PDF in her library stays in Recently Deleted, where
Restore asks her for a new title, because the library allows each title once.

Data only, no schema change. Downgrade does nothing: which PDFs came back is not
recorded, and sending them back to Recently Deleted would delete them in 30 days.
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | Sequence[str] | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Same window as app.models.pattern.RECENTLY_DELETED_FOR, fixed here as at 0021.
RECENTLY_DELETED_FOR = timedelta(days=30)

patterns = sa.table(
    "patterns",
    sa.column("id", sa.Integer()),
    sa.column("owner_id", sa.Integer()),
    sa.column("title", sa.String()),
    sa.column("deleted_at", sa.DateTime(timezone=True)),
)
projects = sa.table(
    "projects",
    sa.column("id", sa.Integer()),
    sa.column("owner_id", sa.Integer()),
    sa.column("deleted_at", sa.DateTime(timezone=True)),
)
project_patterns = sa.table(
    "project_patterns",
    sa.column("project_id", sa.Integer()),
    sa.column("pattern_id", sa.Integer()),
    sa.column("active", sa.Boolean()),
)


def upgrade() -> None:
    bind = op.get_bind()
    cutoff = datetime.now(UTC) - RECENTLY_DELETED_FOR
    went_with_a_project = (
        sa.select(project_patterns.c.pattern_id)
        .join(projects, projects.c.id == project_patterns.c.project_id)
        .where(
            project_patterns.c.pattern_id == patterns.c.id,
            project_patterns.c.active.is_(True),
            projects.c.owner_id == patterns.c.owner_id,
            projects.c.deleted_at == patterns.c.deleted_at,
        )
        .exists()
    )
    candidates = bind.execute(
        sa.select(patterns.c.id, patterns.c.owner_id, patterns.c.title)
        .where(patterns.c.deleted_at > cutoff, went_with_a_project)
        # Most recently deleted first, so if two share a title the newer one wins.
        .order_by(patterns.c.deleted_at.desc(), patterns.c.id.desc())
    ).all()
    for pattern_id, owner_id, title in candidates:
        taken = bind.execute(
            sa.select(patterns.c.id).where(
                patterns.c.owner_id == owner_id,
                patterns.c.title == title,
                patterns.c.deleted_at.is_(None),
            )
        ).first()
        if taken is None:
            bind.execute(
                sa.update(patterns).where(patterns.c.id == pattern_id).values(deleted_at=None)
            )


def downgrade() -> None:
    pass
