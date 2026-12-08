"""Extract PDFs and copy their page-owned work in one database transaction.

The existing file store retains the original until the normal Recently Deleted
purge. Output bytes are saved before the transaction; a failed transaction
removes the newly saved files. This protects against partial database changes.
"""

import copy
import io
from collections.abc import Sequence

from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    DuplicatePatternTitleError,
    InvalidContentError,
    PatternNotFoundError,
)
from app.models.clip import Clip
from app.models.note import Note
from app.models.pattern import Pattern, PatternKind
from app.models.project import ProjectMaterial, ProjectPattern
from app.models.stroke import Stroke
from app.models.types import utc_now
from app.models.user import User
from app.models.whiteboard import Whiteboard, WhiteboardItem
from app.repositories.file_store import FileStore, StoreLimitExceededError
from app.schemas.split import PageRange, SplitOutput, SplitRequest, SplitResult

# How a part's type reads in its name, as the upload form shows it.
KIND_LABELS = {
    PatternKind.PATTERN: "Pattern",
    PatternKind.INSTRUCTIONS: "Instructions",
    PatternKind.PROJECTOR_FILE: "Projector file",
    PatternKind.OTHER: "Other",
}


def _kind_label(part: PageRange) -> str:
    if part.kind == PatternKind.OTHER and part.kind_name:
        return part.kind_name
    return KIND_LABELS[part.kind or PatternKind.PATTERN]


def _part_titles(source_title: str, parts: list[PageRange]) -> list[str]:
    """ "<title> - <type>"; a type used twice also names its pages, to tell them apart."""
    labels = [_kind_label(part) for part in parts]
    folded = [label.casefold() for label in labels]
    titles = []
    for label, part in zip(labels, parts, strict=True):
        title = f"{source_title} - {label}"
        if folded.count(label.casefold()) > 1:
            pages = str(part.start) if part.start == part.end else f"{part.start}-{part.end}"
            title += f" (pages {pages})"
        titles.append(title)
    return titles


class PdfSplitService:
    def __init__(self, db: Session, store: FileStore, max_bytes: int) -> None:
        self._db = db
        self._store = store
        self._max_bytes = max_bytes

    @staticmethod
    def _ranges(request: SplitRequest, pages: int) -> list[tuple[int, int]]:
        if request.split_after is not None:
            points = request.split_after
            if len(set(points)) != len(points) or points != sorted(points):
                raise InvalidContentError("Split points must be unique and in ascending order.")
            if any(point < 1 or point >= pages for point in points):
                raise InvalidContentError("Split points must fall between the first and last page.")
            boundaries = [0, *points, pages]
            ranges = list(zip((p + 1 for p in boundaries[:-1]), boundaries[1:], strict=True))
        else:
            ranges = [(r.start, r.end) for r in request.ranges or []]
            if any(start > end or end > pages for start, end in ranges):
                raise InvalidContentError("Every range must fit within the source PDF.")
        if request.mode == "replace":
            ordered = sorted(ranges)
            if not ordered or ordered[0][0] != 1 or ordered[-1][1] != pages:
                raise InvalidContentError("Replacement must include every original page once.")
            if any(
                left[1] + 1 != right[0] for left, right in zip(ordered, ordered[1:], strict=False)
            ):
                raise InvalidContentError("Replacement ranges cannot overlap or omit pages.")
        return ranges

    def split(self, owner: User, pattern_id: int, request: SplitRequest) -> SplitResult:
        source = self._db.scalar(
            select(Pattern).where(
                Pattern.id == pattern_id,
                Pattern.owner_id == owner.id,
                Pattern.deleted_at.is_(None),
            )
        )
        if source is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
        try:
            reader = PdfReader(str(self._store.path(source.file_key)), strict=True)
            if reader.is_encrypted:
                raise InvalidContentError("Unlock the PDF before splitting it.")
            total = len(reader.pages)
        except (PdfReadError, ValueError, OSError) as exc:
            raise InvalidContentError("This PDF cannot be safely split.") from exc
        if not total:
            raise InvalidContentError("This PDF has no pages.")
        ranges = self._ranges(request, total)
        parts = request.ranges if request.mode == "parts" and request.ranges else None
        if parts:
            titles = _part_titles(source.title, parts)
        else:
            titles = [f"{source.title} — Pages {start}-{end}" for start, end in ranges]
        if any(len(title) > 200 for title in titles):
            raise InvalidContentError("The title is too long to name the parts. Shorten it.")
        if len({title.casefold() for title in titles}) != len(titles):
            raise InvalidContentError("Two parts would have the same name.")
        existing_titles = set(
            self._db.scalars(
                select(Pattern.title).where(
                    Pattern.owner_id == owner.id, Pattern.deleted_at.is_(None)
                )
            )
        )
        if any(title in existing_titles for title in titles):
            raise DuplicatePatternTitleError("You already have a file with one of these names.")
        saved_keys: list[str] = []
        try:
            saved_files = []
            for start, end in ranges:
                writer = PdfWriter()
                for index in range(start - 1, end):
                    writer.add_page(reader.pages[index])
                content = io.BytesIO()
                writer.write(content)
                content.seek(0)
                try:
                    generated = PdfReader(content, strict=True)
                    if len(generated.pages) != end - start + 1:
                        raise InvalidContentError("A resulting PDF is missing pages.")
                except PdfReadError as exc:
                    raise InvalidContentError("A resulting PDF could not be verified.") from exc
                content.seek(0)
                try:
                    stored = self._store.save(content, max_bytes=self._max_bytes)
                except StoreLimitExceededError:
                    raise InvalidContentError(
                        "A resulting PDF exceeds the file size limit."
                    ) from None
                saved_keys.append(stored.key)
                saved_files.append(stored)
            outputs: list[SplitOutput] = []
            replacing = request.mode == "replace" or (
                request.mode == "parts" and not request.keep_original
            )
            copy_projects = request.mode in ("replace", "parts")
            for index, ((start, end), title, stored) in enumerate(
                zip(ranges, titles, saved_files, strict=True)
            ):
                part = parts[index] if parts else None
                kind = part.kind if part and part.kind else source.kind
                new_pattern = Pattern(
                    owner_id=owner.id,
                    title=title,
                    designer=source.designer,
                    designer_tags=copy.deepcopy(source.designer_tags),
                    kind=kind,
                    kind_name=(
                        (part.kind_name if kind == PatternKind.OTHER else None)
                        if part
                        else source.kind_name
                    ),
                    file_key=stored.key,
                    file_size_bytes=stored.size_bytes,
                    original_filename=f"{title}.pdf"[:255],
                    # Parts of one file belong to the same pattern folder (Sprint 5).
                    group_id=source.group_id,
                )
                self._db.add(new_pattern)
                self._db.flush()
                self._copy_page_work(source.id, new_pattern.id, start, end, replacing)
                if copy_projects:
                    self._copy_projects(source.id, new_pattern.id)
                outputs.append(SplitOutput(id=new_pattern.id, title=title, start=start, end=end))
            if replacing:
                source.deleted_at = utc_now()
            self._db.commit()
            return SplitResult(outputs=outputs, original_replaced=replacing)
        except BaseException:
            self._db.rollback()
            for key in saved_keys:
                self._store.delete(key)
            raise

    def _copy_page_work(
        self, source_id: int, target_id: int, start: int, end: int, replacing: bool
    ) -> None:
        notes = self._db.scalars(
            select(Note).where(
                Note.pattern_id == source_id,
                Note.page_number.between(start, end),
            )
        ).all()
        strokes = self._db.scalars(
            select(Stroke).where(
                Stroke.pattern_id == source_id,
                Stroke.page_number.between(start, end),
            )
        ).all()
        clips = self._db.scalars(
            select(Clip).where(
                Clip.pattern_id == source_id,
                Clip.page_number.between(start, end),
            )
        ).all()

        for note in notes:
            self._db.add(
                Note(
                    pattern_id=target_id,
                    project_id=note.project_id,
                    origin_project_name=note.origin_project_name,
                    page_number=note.page_number - start + 1,
                    body=note.body,
                    is_deleted=note.is_deleted,
                    created_at=note.created_at,
                )
            )
        for stroke in strokes:
            self._db.add(
                Stroke(
                    pattern_id=target_id,
                    page_number=stroke.page_number - start + 1,
                    points=copy.deepcopy(stroke.points),
                    color=stroke.color,
                    width=stroke.width,
                    is_deleted=stroke.is_deleted,
                    created_at=stroke.created_at,
                )
            )
        clip_ids: dict[int, int] = {}
        for clip in clips:
            new = Clip(
                pattern_id=target_id,
                project_id=clip.project_id if replacing else None,
                page_number=clip.page_number - start + 1,
                x=clip.x,
                y=clip.y,
                width=clip.width,
                height=clip.height,
                title=clip.title,
                description=clip.description,
                tags=copy.deepcopy(clip.tags),
                strokes_snapshot=copy.deepcopy(clip.strokes_snapshot),
                is_deleted=clip.is_deleted,
                created_at=clip.created_at,
            )
            self._db.add(new)
            self._db.flush()
            clip_ids[clip.id] = new.id
        boards = self._db.scalars(
            select(Whiteboard).where(Whiteboard.pattern_id == source_id)
        ).all()
        for old_board in boards:
            new_board = Whiteboard(
                pattern_id=target_id, name=old_board.name, created_at=old_board.created_at
            )
            self._db.add(new_board)
            self._db.flush()
            items = self._db.scalars(
                select(WhiteboardItem).where(WhiteboardItem.whiteboard_id == old_board.id)
            ).all()
            for old_item in items:
                mapped_id = clip_ids.get(old_item.clip_id)
                if mapped_id is not None:
                    self._db.add(
                        WhiteboardItem(
                            whiteboard_id=new_board.id,
                            clip_id=mapped_id,
                            x=old_item.x,
                            y=old_item.y,
                            width=old_item.width,
                            created_at=old_item.created_at,
                            moved_at=old_item.moved_at,
                        )
                    )

    def _copy_projects(self, source_id: int, target_id: int) -> None:
        source_associations: Sequence[ProjectPattern] = self._db.scalars(
            select(ProjectPattern).where(ProjectPattern.pattern_id == source_id)
        ).all()
        for old in source_associations:
            association = ProjectPattern(
                project_id=old.project_id,
                pattern_id=target_id,
                size=old.size,
                active=old.active,
                material_notes=old.material_notes,
                created_at=old.created_at,
            )
            self._db.add(association)
            for material in old.materials:
                association.materials.append(
                    ProjectMaterial(
                        name=material.name,
                        quantity=material.quantity,
                        unit=material.unit,
                        position=material.position,
                    )
                )
