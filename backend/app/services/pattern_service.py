"""Pattern rules: uploading to your own library, reading only your own patterns,
and deleting them through Recently Deleted.

No HTTP here. The service receives a plain binary stream and plain values.
"""

import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path, PureWindowsPath
from typing import BinaryIO

from sqlalchemy.orm import Session

from app.core.errors import (
    AlreadyAvailableOfflineError,
    DuplicatePatternTitleError,
    FileTooLargeError,
    NotAPdfError,
    NotAvailableOfflineError,
    PatternNotDeletedError,
    PatternNotFoundError,
    PdfNotAloneError,
)
from app.models.pattern import RECENTLY_DELETED_FOR, Pattern, PatternKind, PatternSort
from app.models.pattern_group import PatternGroup
from app.models.types import utc_now
from app.models.user import User
from app.models.whiteboard import DEFAULT_WHITEBOARD_NAME, Whiteboard
from app.repositories.file_store import FileStore, StoreLimitExceededError
from app.repositories.pattern_repository import PatternPage, PatternRepository
from app.repositories.whiteboard_repository import WhiteboardRepository
from app.services.image_to_pdf import images_to_pdf, is_accepted_image

# Product owner rule: 100 MB per PDF. Binary megabytes, matching how Finder,
# Files, and Windows Explorer usually report file sizes.
MAX_UPLOAD_BYTES = 100 * 1024 * 1024

# The PDF spec puts "%PDF-" at the start of the file. Some real-world tools write
# a few junk bytes first, and readers accept the marker anywhere in the first 1 KiB.
PDF_MARKER = b"%PDF-"
PDF_MARKER_WINDOW = 1024


@dataclass(frozen=True)
class IncomingFile:
    """One file from the upload form: the name her device gave it, and its bytes."""

    filename: str | None
    stream: BinaryIO


@dataclass(frozen=True)
class DesignerTagPage:
    items: list[str]
    total: int


def _distinct_page(
    names: Iterable[str], *, q: str | None, page: int, page_size: int
) -> DesignerTagPage:
    """One page of names, each once ignoring case (first spelling wins), A to Z."""
    by_key: dict[str, str] = {}
    for name in names:
        by_key.setdefault(name.casefold(), name)
    found = sorted(by_key.values(), key=str.casefold)
    if q:
        needle = q.casefold()
        found = [name for name in found if needle in name.casefold()]
    start = (page - 1) * page_size
    return DesignerTagPage(items=found[start : start + page_size], total=len(found))


def _kind_name_for(kind: PatternKind, kind_name: str | None) -> str | None:
    """Only an "other" PDF carries her own name for its type."""
    return kind_name if kind == PatternKind.OTHER else None


def _is_pdf(stream: BinaryIO) -> bool:
    stream.seek(0)
    found = PDF_MARKER in stream.read(PDF_MARKER_WINDOW)
    stream.seek(0)
    return found


def _size_of(stream: BinaryIO) -> int:
    size = stream.seek(0, 2)
    stream.seek(0)
    return size


def _as_pdf_name(raw: str | None) -> str:
    """IMG_1234.HEIC is saved as IMG_1234.pdf, since the PDF is what we keep."""
    name = PureWindowsPath(raw or "").name.strip()
    return f"{Path(name).stem or 'photos'}.pdf"


def _clean_filename(raw: str | None) -> str:
    """Keep only the last path segment and strip any non-ASCII characters for headers."""
    # PureWindowsPath splits on both / and \\, whichever OS the browser ran on.
    name = PureWindowsPath(raw or "").name.strip()
    if not name:
        name = "pattern.pdf"
    normalized = unicodedata.normalize("NFKD", name)
    safe = normalized.encode("ascii", errors="ignore").decode("ascii")
    safe = safe.strip() or "pattern.pdf"
    return safe[:255]


class PatternService:
    def __init__(self, db: Session, store: FileStore, max_upload_bytes: int) -> None:
        self._db = db
        self._store = store
        self._max_upload_bytes = max_upload_bytes
        self._patterns = PatternRepository(db)
        self._whiteboards = WhiteboardRepository(db)

    def upload(
        self,
        owner: User,
        *,
        title: str,
        designer: str | None,
        files: Sequence[IncomingFile],
        designer_tags: list[str] | None = None,
        kind: PatternKind = PatternKind.PATTERN,
        kind_name: str | None = None,
        group: PatternGroup | None = None,
    ) -> Pattern:
        """`group` is the pattern folder it goes into, if any. A folder made for this
        upload is committed with the file, or rolled back with it."""
        # Cheapest checks first, so a refused upload never writes to disk.
        if self._patterns.title_exists_for_owner(owner.id, title):
            raise DuplicatePatternTitleError(
                f"You already have a pattern called '{title}'. Choose a different title."
            )
        filename, stream = self._as_one_pdf(files)

        try:
            stored = self._store.save(stream, max_bytes=self._max_upload_bytes)
        except StoreLimitExceededError:
            raise FileTooLargeError(self._too_large_message()) from None

        try:
            pattern = self._patterns.add(
                Pattern(
                    owner_id=owner.id,
                    title=title,
                    designer=designer,
                    designer_tags=designer_tags or [],
                    kind=kind,
                    kind_name=_kind_name_for(kind, kind_name),
                    file_key=stored.key,
                    file_size_bytes=stored.size_bytes,
                    original_filename=_clean_filename(filename),
                    group=group,
                )
            )
            # Every pattern comes with its Clips whiteboard (AT-3.5, AT-3.10).
            self._whiteboards.add(Whiteboard(pattern_id=pattern.id, name=DEFAULT_WHITEBOARD_NAME))
            self._db.commit()
        except BaseException:
            # The database refused the row (or something else failed): don't leave an
            # orphan file using storage that nobody can ever see or delete.
            self._db.rollback()
            self._store.delete(stored.key)
            raise
        return pattern

    def _as_one_pdf(self, files: Sequence[IncomingFile]) -> tuple[str | None, BinaryIO]:
        """The single PDF to store: a PDF as it came, or her photos made into one.

        Photos (JPG, PNG, HEIC) become one PDF with a page per photo, in the order
        she picked them. A PDF can't be combined with anything, so it comes alone.
        """
        if not files:
            raise NotAPdfError("Choose a PDF or photos to add.")
        if len(files) == 1 and _is_pdf(files[0].stream):
            return files[0].filename, files[0].stream
        for file in files:
            if _is_pdf(file.stream):
                raise PdfNotAloneError(
                    "Add a PDF on its own. Only photos can be combined into one PDF."
                )
            if not is_accepted_image(file.stream):
                name = _clean_filename(file.filename) if len(files) > 1 else "That file"
                raise NotAPdfError(
                    f"{name} is not a PDF or a photo. Choose a PDF, JPG, PNG or HEIC file."
                )
        # The 100 MB rule applies to what she sends as well as to what we store.
        if sum(_size_of(file.stream) for file in files) > self._max_upload_bytes:
            raise FileTooLargeError(self._too_large_message())
        pdf = images_to_pdf([(_clean_filename(f.filename), f.stream) for f in files])
        return _as_pdf_name(files[0].filename), pdf

    def _too_large_message(self) -> str:
        limit_mb = self._max_upload_bytes // (1024 * 1024)
        return f"Files can be at most {limit_mb} MB."

    def list(
        self,
        owner: User,
        *,
        q: str | None,
        sort: PatternSort,
        page: int,
        page_size: int,
        deleted: bool = False,
        available_offline: bool | None = None,
        group_id: int | None = None,
        grouped: bool | None = None,
    ) -> PatternPage:
        """Her library, or with `deleted`, her Recently Deleted.

        `group_id` keeps only the files in one pattern folder; `grouped` keeps only
        files in some folder (True) or on their own (False).
        """
        return self._patterns.list_for_owner(
            owner.id,
            q=q,
            sort=sort,
            page=page,
            page_size=page_size,
            deleted_after=_cutoff(utc_now()) if deleted else None,
            available_offline=available_offline,
            group_id=group_id,
            grouped=grouped,
        )

    def get(self, owner: User, pattern_id: int) -> Pattern:
        """Someone else's pattern is reported as not found, so its existence is not revealed."""
        pattern = self._patterns.get_for_owner(owner.id, pattern_id)
        if pattern is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
        return pattern

    def update(
        self,
        owner: User,
        pattern_id: int,
        *,
        title: str | None,
        designer: str | None,
        designer_set: bool,
        kind: PatternKind | None = None,
        kind_name: str | None = None,
    ) -> Pattern:
        """Change a pattern's title, designer or kind. A field left out stays as it was.

        Titles stay unique in her library, as at upload.
        """
        pattern = self.get(owner, pattern_id)
        if title is not None:
            if self._patterns.title_exists_for_owner(owner.id, title, except_id=pattern.id):
                raise DuplicatePatternTitleError(
                    f"You already have a pattern called '{title}'. Choose a different title."
                )
            pattern.title = title
        if designer_set:
            pattern.designer = designer
        if kind is not None:
            pattern.kind = kind
            pattern.kind_name = _kind_name_for(kind, kind_name)
        self._db.commit()
        return pattern

    def make_available_offline(self, owner: User, pattern_id: int) -> Pattern:
        """Remember on her account that every device should keep this PDF offline."""
        pattern = self.get(owner, pattern_id)
        if pattern.available_offline:
            raise AlreadyAvailableOfflineError(f"'{pattern.title}' is already available offline.")
        pattern.available_offline = True
        self._db.commit()
        return pattern

    def remove_download(self, owner: User, pattern_id: int) -> Pattern:
        """Stop keeping this PDF offline; each device deletes its copy when it next checks."""
        pattern = self.get(owner, pattern_id)
        if not pattern.available_offline:
            raise NotAvailableOfflineError(f"'{pattern.title}' is not available offline.")
        pattern.available_offline = False
        self._db.commit()
        return pattern

    def update_designer_tags(
        self, owner: User, pattern_id: int, designer_tags: Sequence[str]
    ) -> Pattern:
        pattern = self.get(owner, pattern_id)
        pattern.designer_tags = list(designer_tags)
        self._db.commit()
        return pattern

    def list_designer_tags(
        self, owner: User, *, q: str | None, page: int, page_size: int
    ) -> DesignerTagPage:
        """Return distinct tags still used on the owner's active patterns."""
        tags = (
            tag
            for pattern_tags in self._patterns.designer_tags_for_owner(owner.id)
            for tag in pattern_tags
        )
        return _distinct_page(tags, q=q, page=page, page_size=page_size)

    def list_kind_names(
        self, owner: User, *, q: str | None, page: int, page_size: int
    ) -> DesignerTagPage:
        """Types she named herself that a PDF in her library still uses.

        Like Designer Tags, a name is offered again only while some PDF has it.
        """
        names = self._patterns.kind_names_for_owner(owner.id)
        return _distinct_page(names, q=q, page=page, page_size=page_size)

    def update_reading_position(self, owner: User, pattern_id: int, page: int) -> Pattern:
        """Save the last page viewed for one of the owner's patterns."""
        pattern = self._patterns.set_last_viewed_page_for_owner(owner.id, pattern_id, page)
        if pattern is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

        self._db.commit()
        return pattern

    def file_path(self, owner: User, pattern_id: int) -> tuple[Pattern, Path]:
        pattern = self.get(owner, pattern_id)
        return pattern, self._store.path(pattern.file_key)

    def delete(self, owner: User, pattern_id: int) -> None:
        """Move a pattern to Recently Deleted. Nothing is removed yet."""
        pattern = self.get(owner, pattern_id)
        pattern.deleted_at = utc_now()
        self._db.commit()

    def restore(self, owner: User, pattern_id: int, *, title: str | None = None) -> Pattern:
        """Bring a pattern back from Recently Deleted, with its clips and whiteboard.

        `title` restores it under a new name, for when its old one is taken.
        """
        pattern = self._get_deleted(owner, pattern_id)
        new_title = title or pattern.title
        if self._patterns.title_exists_for_owner(owner.id, new_title):
            raise DuplicatePatternTitleError(
                f"You already have a pattern called '{new_title}'. "
                "Choose a different title to restore this one."
            )
        pattern.title = new_title
        pattern.deleted_at = None
        self._db.commit()
        return pattern

    def delete_forever(self, owner: User, pattern_id: int) -> None:
        """Remove a pattern in Recently Deleted for good, without waiting."""
        self._remove(self._get_deleted(owner, pattern_id))

    def remove_expired(self, *, now: datetime | None = None) -> int:
        """The daily clean-up: remove every user's patterns whose time is up.

        Returns how many were removed.
        """
        expired = self._patterns.list_expired(cutoff=_cutoff(now or utc_now()))
        for pattern in expired:
            self._remove(pattern)
        return len(expired)

    def _get_deleted(self, owner: User, pattern_id: int) -> Pattern:
        if self._patterns.get_for_owner(owner.id, pattern_id) is not None:
            raise PatternNotDeletedError(
                f"Pattern {pattern_id} is in your library, not in Recently Deleted."
            )
        pattern = self._patterns.get_deleted_for_owner(
            owner.id, pattern_id, cutoff=_cutoff(utc_now())
        )
        if pattern is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
        return pattern

    def _remove(self, pattern: Pattern) -> None:
        # The row goes first: if the commit fails, the file is still there to match it.
        file_key = pattern.file_key
        self._patterns.delete(pattern)
        self._db.commit()
        self._store.delete(file_key)


def _cutoff(now: datetime) -> datetime:
    """Patterns deleted at or before this moment have used up their time."""
    return now - RECENTLY_DELETED_FOR
