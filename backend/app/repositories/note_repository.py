"""Data access for notes.

Every query takes the owner's id and joins through the note's pattern. As with
clips, there is no method that can read a note without knowing whose it is.
Deleted notes are invisible to every read.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import ColumnElement, exists, func, or_, select
from sqlalchemy.orm import Session

from app.models.note import Note, NoteSort
from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern


@dataclass(frozen=True)
class NotePage:
    items: list[Note]
    total: int


def _order_by(sort: NoteSort) -> list[ColumnElement[Any]]:
    # `id` breaks ties so page boundaries are stable. Within a page number, notes
    # stay oldest first so the sidebar reads in the order they were written.
    match sort:
        case NoteSort.CREATED_AT:
            return [Note.created_at.asc(), Note.id.asc()]
        case NoteSort.CREATED_AT_DESC:
            return [Note.created_at.desc(), Note.id.desc()]
        case NoteSort.PAGE:
            return [Note.page_number.asc(), Note.created_at.asc(), Note.id.asc()]
        case NoteSort.PAGE_DESC:
            return [Note.page_number.desc(), Note.created_at.asc(), Note.id.asc()]


def _visible_to(owner_id: int, pattern_id: int) -> list[ColumnElement[bool]]:
    # A project note shows only while its pattern is filed under its project and
    # the project is not in Recently Deleted. Taking the pattern out, or deleting the
    # project, hides the note; filing it again or restoring the project brings it back.
    still_filed = exists().where(
        ProjectPattern.project_id == Note.project_id,
        ProjectPattern.pattern_id == Note.pattern_id,
        Project.id == Note.project_id,
        Project.deleted_at.is_(None),
    )
    return [
        Note.pattern_id == pattern_id,
        Pattern.owner_id == owner_id,
        Note.is_deleted.is_(False),
        or_(Note.project_id.is_(None), still_filed),
    ]


class NoteRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, note: Note) -> Note:
        self._db.add(note)
        self._db.flush()
        return note

    def get_for_owner(self, owner_id: int, pattern_id: int, note_id: int) -> Note | None:
        statement = (
            select(Note)
            .join(Pattern, Note.pattern_id == Pattern.id)
            .where(Note.id == note_id, *_visible_to(owner_id, pattern_id))
        )
        return self._db.scalars(statement).one_or_none()

    def list_for_owner(
        self,
        owner_id: int,
        pattern_id: int,
        *,
        page_number: int | None,
        project_id: int | None = None,
        q: str | None,
        sort: NoteSort,
        page: int,
        page_size: int,
    ) -> NotePage:
        filters = _visible_to(owner_id, pattern_id)
        if page_number is not None:
            filters.append(Note.page_number == page_number)
        if project_id is not None:
            filters.append(Note.project_id == project_id)
        if q:
            # Case-insensitive "contains", with % and _ taken literally.
            filters.append(func.lower(Note.body).contains(q.lower(), autoescape=True))

        base = select(Note).join(Pattern, Note.pattern_id == Pattern.id).where(*filters)
        total = self._db.scalar(select(func.count()).select_from(base.subquery())) or 0
        statement = base.order_by(*_order_by(sort)).limit(page_size).offset((page - 1) * page_size)
        return NotePage(items=list(self._db.scalars(statement)), total=total)
