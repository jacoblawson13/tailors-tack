"""Stroke rules: lines are drawn on one of your own patterns, only you can see
them, and an erased line can be brought back by undo.

No HTTP here.
"""

from sqlalchemy.orm import Session

from app.core.errors import PatternNotFoundError, StrokeNotErasedError, StrokeNotFoundError
from app.models.stroke import Stroke, StrokeSort
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.stroke_repository import StrokePage, StrokeRepository


class StrokeService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._strokes = StrokeRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern, or one in Recently Deleted, is reported as not found."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def create(
        self,
        owner: User,
        pattern_id: int,
        *,
        page_number: int,
        points: list[tuple[float, float]],
        color: str,
        width: float,
    ) -> Stroke:
        self._require_pattern(owner, pattern_id)
        stroke = self._strokes.add(
            Stroke(
                pattern_id=pattern_id,
                page_number=page_number,
                points=[[x, y] for x, y in points],
                color=color,
                width=width,
            )
        )
        self._db.commit()
        return stroke

    def list(
        self,
        owner: User,
        pattern_id: int,
        *,
        page_number: int | None,
        sort: StrokeSort,
        page: int,
        page_size: int,
    ) -> StrokePage:
        self._require_pattern(owner, pattern_id)
        return self._strokes.list_for_owner(
            owner.id, pattern_id, page_number=page_number, sort=sort, page=page, page_size=page_size
        )

    def erase(self, owner: User, pattern_id: int, stroke_id: int) -> None:
        """Soft delete: the eraser, or undoing a line just drawn."""
        self._require_pattern(owner, pattern_id)
        stroke = self._strokes.get_for_owner(owner.id, pattern_id, stroke_id)
        if stroke is None:
            raise StrokeNotFoundError(f"Stroke {stroke_id} does not exist.")
        stroke.is_deleted = True
        self._db.commit()

    def restore(self, owner: User, pattern_id: int, stroke_id: int) -> Stroke:
        """Bring back an erased line: undoing the eraser."""
        self._require_pattern(owner, pattern_id)
        stroke = self._strokes.get_for_owner(owner.id, pattern_id, stroke_id, include_erased=True)
        if stroke is None:
            raise StrokeNotFoundError(f"Stroke {stroke_id} does not exist.")
        if not stroke.is_deleted:
            raise StrokeNotErasedError(f"Stroke {stroke_id} has not been erased.")
        stroke.is_deleted = False
        self._db.commit()
        return stroke
