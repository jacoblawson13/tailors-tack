"""Note rules: notes belong to one of your own patterns, and only you can see them.

No HTTP here.
"""

from sqlalchemy.orm import Session

from app.core.errors import NoteNotFoundError, PatternNotFoundError
from app.models.note import Note, NoteSort
from app.models.user import User
from app.repositories.note_repository import NotePage, NoteRepository
from app.repositories.pattern_repository import PatternRepository


class NoteService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._notes = NoteRepository(db)
        self._patterns = PatternRepository(db)

    def _require_pattern(self, owner: User, pattern_id: int) -> None:
        """Someone else's pattern, or one in Recently Deleted, is reported as not found."""
        if self._patterns.get_for_owner(owner.id, pattern_id) is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")

    def create(self, owner: User, pattern_id: int, *, page_number: int, body: str) -> Note:
        self._require_pattern(owner, pattern_id)
        note = self._notes.add(Note(pattern_id=pattern_id, page_number=page_number, body=body))
        self._db.commit()
        return note

    def list(
        self,
        owner: User,
        pattern_id: int,
        *,
        page_number: int | None,
        q: str | None,
        sort: NoteSort,
        page: int,
        page_size: int,
    ) -> NotePage:
        self._require_pattern(owner, pattern_id)
        return self._notes.list_for_owner(
            owner.id,
            pattern_id,
            page_number=page_number,
            q=q,
            sort=sort,
            page=page,
            page_size=page_size,
        )

    def get(self, owner: User, pattern_id: int, note_id: int) -> Note:
        self._require_pattern(owner, pattern_id)
        note = self._notes.get_for_owner(owner.id, pattern_id, note_id)
        if note is None:
            raise NoteNotFoundError(f"Note {note_id} does not exist.")
        return note

    def edit(self, owner: User, pattern_id: int, note_id: int, body: str) -> Note:
        """Only the text changes; the note stays on its page (AT-5.4)."""
        note = self.get(owner, pattern_id, note_id)
        note.body = body
        self._db.commit()
        return note

    def delete(self, owner: User, pattern_id: int, note_id: int) -> None:
        """Soft delete. The pattern and its other notes are untouched (AT-5.5)."""
        note = self.get(owner, pattern_id, note_id)
        note.is_deleted = True
        self._db.commit()
