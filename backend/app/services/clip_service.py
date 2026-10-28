"""Clip rules: clips belong to one of your own patterns, and only you can see them.

No HTTP here.
"""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError
from app.models.clip import Clip, ClipSort
from app.models.stroke import Stroke
from app.models.user import User
from app.repositories.clip_repository import ClipPage, ClipRepository
from app.repositories.pattern_repository import PatternRepository


def _touches_clip(stroke: Stroke, region: tuple[float, float, float, float]) -> bool:
    """Keep lines whose bounds overlap the clip, including dots and crossing lines.

    A conservative pen-width margin handles strokes touching the boundary; the
    canvas crops the actual ink, so including a little extra data is harmless.
    """
    if not stroke.points:
        return False
    left, top, right, bottom = region
    margin = stroke.width
    xs = [point[0] for point in stroke.points]
    ys = [point[1] for point in stroke.points]
    return (
        min(xs) <= right + margin
        and max(xs) >= left - margin
        and min(ys) <= bottom + margin
        and max(ys) >= top - margin
    )


class ClipService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._clips = ClipRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern is reported as not found, like one that never existed."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def create(
        self,
        owner: User,
        pattern_id: int,
        *,
        page_number: int,
        x: float,
        y: float,
        width: float,
        height: float,
        title: str | None,
        tags: list[str] | None = None,
    ) -> Clip:
        self._require_pattern(owner, pattern_id)
        # Snapshot only visible, saved lines from this page. A later erase, undo,
        # or new drawing must not change an existing clip. Keep drawing order.
        strokes = self._db.scalars(
            select(Stroke)
            .where(
                Stroke.pattern_id == pattern_id,
                Stroke.page_number == page_number,
                Stroke.is_deleted.is_(False),
            )
            .order_by(Stroke.created_at, Stroke.id)
        ).all()
        region = (x, y, x + width, y + height)
        snapshot = [
            {
                "points": [list(point) for point in stroke.points],
                "color": stroke.color,
                "width": stroke.width,
            }
            for stroke in strokes
            if _touches_clip(stroke, region)
        ]
        clip = self._clips.add(
            Clip(
                pattern_id=pattern_id,
                page_number=page_number,
                x=x,
                y=y,
                width=width,
                height=height,
                title=title,
                tags=tags or [],
                annotation_strokes=snapshot,
            )
        )
        self._db.commit()
        return clip

    def list(
        self,
        owner: User,
        pattern_id: int,
        *,
        q: str | None,
        sort: ClipSort,
        page: int,
        page_size: int,
    ) -> ClipPage:
        self._require_pattern(owner, pattern_id)
        return self._clips.list_for_owner(
            owner.id, pattern_id, q=q, sort=sort, page=page, page_size=page_size
        )

    def library(
        self,
        owner: User,
        *,
        q: str | None,
        tag: str | None,
        sort: ClipSort,
        page: int,
        page_size: int,
    ) -> ClipPage:
        return self._clips.list_for_owner(
            owner.id, None, q=q, tag=tag, sort=sort, page=page, page_size=page_size
        )

    def update_tags(self, owner: User, pattern_id: int, clip_id: int, tags: Sequence[str]) -> Clip:
        clip = self.get(owner, pattern_id, clip_id)
        clip.tags = list(tags)
        self._db.commit()
        return clip

    def get(self, owner: User, pattern_id: int, clip_id: int) -> Clip:
        self._require_pattern(owner, pattern_id)
        clip = self._clips.get_for_owner(owner.id, pattern_id, clip_id)
        if clip is None:
            raise ClipNotFoundError(f"Clip {clip_id} does not exist.")
        return clip

    def rename(self, owner: User, pattern_id: int, clip_id: int, title: str | None) -> Clip:
        """Only the title changes. The rectangle, and so the picture, never does (AT-3.7)."""
        clip = self.get(owner, pattern_id, clip_id)
        clip.title = title
        self._db.commit()
        return clip

    def delete(self, owner: User, pattern_id: int, clip_id: int) -> None:
        """Soft delete. The pattern and its other clips are untouched (AT-3.8)."""
        clip = self.get(owner, pattern_id, clip_id)
        clip.is_deleted = True
        self._db.commit()
