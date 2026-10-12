"""Pattern rules: uploading to your own library and reading only your own patterns.

No HTTP here. The service receives a plain binary stream and plain values.
"""

import unicodedata
from pathlib import Path, PureWindowsPath
from typing import BinaryIO

from sqlalchemy.orm import Session

from app.core.errors import (
    DuplicatePatternTitleError,
    FileTooLargeError,
    NotAPdfError,
    PatternNotFoundError,
)
from app.models.pattern import Pattern, PatternSort
from app.models.user import User
from app.models.whiteboard import DEFAULT_WHITEBOARD_NAME, Whiteboard
from app.repositories.file_store import FileStore, StoreLimitExceededError
from app.repositories.pattern_repository import PatternPage, PatternRepository
from app.repositories.whiteboard_repository import WhiteboardRepository

# Product owner rule: 100 MB per PDF. Binary megabytes, matching how Finder,
# Files, and Windows Explorer usually report file sizes.
MAX_UPLOAD_BYTES = 100 * 1024 * 1024

# The PDF spec puts "%PDF-" at the start of the file. Some real-world tools write
# a few junk bytes first, and readers accept the marker anywhere in the first 1 KiB.
PDF_MARKER = b"%PDF-"
PDF_MARKER_WINDOW = 1024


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
        filename: str | None,
        stream: BinaryIO,
    ) -> Pattern:
        # Cheapest checks first, so a refused upload never writes to disk.
        if self._patterns.title_exists_for_owner(owner.id, title):
            raise DuplicatePatternTitleError(
                f"You already have a pattern called '{title}'. Choose a different title."
            )
        if PDF_MARKER not in stream.read(PDF_MARKER_WINDOW):
            raise NotAPdfError("That file is not a PDF. Choose a PDF file.")
        stream.seek(0)

        try:
            stored = self._store.save(stream, max_bytes=self._max_upload_bytes)
        except StoreLimitExceededError:
            limit_mb = self._max_upload_bytes // (1024 * 1024)
            raise FileTooLargeError(f"PDFs can be at most {limit_mb} MB.") from None

        try:
            pattern = self._patterns.add(
                Pattern(
                    owner_id=owner.id,
                    title=title,
                    designer=designer,
                    file_key=stored.key,
                    file_size_bytes=stored.size_bytes,
                    original_filename=_clean_filename(filename),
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

    def list(
        self, owner: User, *, q: str | None, sort: PatternSort, page: int, page_size: int
    ) -> PatternPage:
        return self._patterns.list_for_owner(
            owner.id, q=q, sort=sort, page=page, page_size=page_size
        )

    def get(self, owner: User, pattern_id: int) -> Pattern:
        """Someone else's pattern is reported as not found, so its existence is not revealed."""
        pattern = self._patterns.get_for_owner(owner.id, pattern_id)
        if pattern is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
        return pattern

    def file_path(self, owner: User, pattern_id: int) -> tuple[Pattern, Path]:
        pattern = self.get(owner, pattern_id)
        return pattern, self._store.path(pattern.file_key)
