"""Clip rules: clips belong to one of your own patterns, and only you can see them.

No HTTP here.
"""

from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError, ProjectNotFoundError
from app.models.clip import Clip, ClipSort, SnapshotLine
from app.models.stroke import Stroke
from app.models.user import User
from app.repositories.clip_repository import ClipPage, ClipRepository
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.stroke_repository import StrokeRepository


def _crosses_box(stroke: Stroke, x: float, y: float, width: float, height: float) -> bool:
    """Whether any part of the line, counting its thickness, may fall inside the box.

    The thickness is a fraction of the page's width, and the page's height is not
    known here, so half of it is allowed on every side. On a portrait page that
    leans towards keeping a line that only just misses the box; the clip's own
    edges cut off whatever falls outside.
    """
    reach = stroke.width / 2
    xs = [point[0] for point in stroke.points]
    ys = [point[1] for point in stroke.points]
    return (
        min(xs) - reach < x + width
        and max(xs) + reach > x
        and min(ys) - reach < y + height
        and max(ys) + reach > y
    )


class ClipService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._clips = ClipRepository(db)
        self._patterns = PatternRepository(db)
        self._projects = ProjectRepository(db)
        self._strokes = StrokeRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern is reported as not found, like one that never existed."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def _check_project(self, owner: User, pattern_id: int, project_id: int | None) -> None:
        if (
            project_id is not None
            and self._projects.get_filed(owner.id, project_id, pattern_id) is None
        ):
            raise ProjectNotFoundError(f"Project {project_id} does not contain this PDF.")

    def assign_project(
        self, owner: User, pattern_id: int, clip_id: int, project_id: int | None
    ) -> Clip:
        clip = self.get(owner, pattern_id, clip_id)
        self._check_project(owner, pattern_id, project_id)
        clip.project_id = project_id
        self._db.commit()
        return clip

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
        project_id: int | None = None,
    ) -> Clip:
        self._require_pattern(owner, pattern_id)
        self._check_project(owner, pattern_id, project_id)
        # A snapshot, by product decision: the clip keeps the drawings as they are now.
        snapshot: list[SnapshotLine] = [
            {"points": stroke.points, "color": stroke.color, "width": stroke.width}
            for stroke in self._strokes.list_on_page(owner.id, pattern_id, page_number)
            if stroke.points and _crosses_box(stroke, x, y, width, height)
        ]
        clip = self._clips.add(
            Clip(
                pattern_id=pattern_id,
                project_id=project_id,
                page_number=page_number,
                x=x,
                y=y,
                width=width,
                height=height,
                title=title,
                tags=tags or [],
                strokes_snapshot=snapshot,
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

    def update_description(
        self, owner: User, pattern_id: int, clip_id: int, description: str
    ) -> Clip:
        """Persist unrestricted clip text without modifying its source geometry."""
        clip = self.get(owner, pattern_id, clip_id)
        clip.description = description
        self._db.commit()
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
