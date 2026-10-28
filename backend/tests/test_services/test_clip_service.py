import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError
from app.models.clip import Clip, ClipSort
from app.models.pattern import Pattern
from app.models.stroke import Stroke
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.clip_service import ClipService

BOX = {"page_number": 2, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.25}


def _user(db: Session, name: str) -> User:
    return UserRepository(db).add(
        User(username=name, email=f"{name}@example.com", password_hash="x")
    )


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def other(db_session: Session) -> User:
    return _user(db_session, "other")


@pytest.fixture
def pattern(db_session: Session, owner: User) -> Pattern:
    return PatternRepository(db_session).add(
        Pattern(
            owner_id=owner.id,
            title="Chloe Dress",
            file_key="k1",
            file_size_bytes=1,
            original_filename="p.pdf",
        )
    )


@pytest.fixture
def service(db_session: Session) -> ClipService:
    return ClipService(db_session)


# --- Create ----------------------------------------------------------------------


def test_create_saves_the_rectangle_and_title(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")

    assert clip.id is not None
    assert (clip.page_number, clip.x, clip.y, clip.width, clip.height) == (2, 0.1, 0.2, 0.5, 0.25)
    assert clip.title == "Yardage"
    assert clip.is_deleted is False
    assert clip.created_at.tzinfo is not None


def test_create_allows_an_untitled_clip(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    assert service.create(owner, pattern.id, **BOX, title=None).title is None


def test_create_on_another_users_pattern_is_refused_as_not_found(
    service: ClipService, db_session: Session, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError) as caught:
        service.create(other, pattern.id, **BOX, title="Mine now")

    assert caught.value.code == "pattern_not_found"
    assert db_session.scalars(select(Clip)).all() == []


# --- Read ------------------------------------------------------------------------


def test_list_on_another_users_pattern_is_refused_as_not_found(
    service: ClipService, owner: User, other: User, pattern: Pattern
) -> None:
    service.create(owner, pattern.id, **BOX, title="Yardage")

    with pytest.raises(PatternNotFoundError):
        service.list(other, pattern.id, q=None, sort=ClipSort.CREATED_AT, page=1, page_size=25)


def test_get_another_users_clip_is_refused_as_not_found(
    service: ClipService, owner: User, other: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")

    with pytest.raises(PatternNotFoundError):
        service.get(other, pattern.id, clip.id)


def test_get_a_missing_clip_says_clip_not_found(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(ClipNotFoundError) as caught:
        service.get(owner, pattern.id, 999)

    assert caught.value.code == "clip_not_found"


# --- Rename ----------------------------------------------------------------------


def test_rename_changes_only_the_title(service: ClipService, owner: User, pattern: Pattern) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")

    renamed = service.rename(owner, pattern.id, clip.id, "Fabric needed")

    assert renamed.title == "Fabric needed"
    assert (renamed.page_number, renamed.x, renamed.y, renamed.width, renamed.height) == (
        2,
        0.1,
        0.2,
        0.5,
        0.25,
    )


def test_rename_to_nothing_makes_the_clip_untitled(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")

    assert service.rename(owner, pattern.id, clip.id, None).title is None


def test_rename_another_users_clip_is_refused_and_changes_nothing(
    service: ClipService, owner: User, other: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")

    with pytest.raises(PatternNotFoundError):
        service.rename(other, pattern.id, clip.id, "Hijacked")

    assert service.get(owner, pattern.id, clip.id).title == "Yardage"


# --- Delete ----------------------------------------------------------------------


def test_delete_hides_the_clip_but_keeps_the_pattern_and_other_clips(
    service: ClipService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    gone = service.create(owner, pattern.id, **BOX, title="Gone")
    kept = service.create(owner, pattern.id, **BOX, title="Kept")

    service.delete(owner, pattern.id, gone.id)

    with pytest.raises(ClipNotFoundError):
        service.get(owner, pattern.id, gone.id)
    remaining = service.list(
        owner, pattern.id, q=None, sort=ClipSort.CREATED_AT, page=1, page_size=25
    )
    assert [c.id for c in remaining.items] == [kept.id]
    assert db_session.get(Pattern, pattern.id) is not None
    # Soft delete: the row is still there, flagged.
    assert db_session.get(Clip, gone.id) is not None
    assert db_session.get(Clip, gone.id).is_deleted is True  # type: ignore[union-attr]


def test_deleting_twice_says_clip_not_found(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")
    service.delete(owner, pattern.id, clip.id)

    with pytest.raises(ClipNotFoundError):
        service.delete(owner, pattern.id, clip.id)


def test_a_deleted_clip_cannot_be_renamed(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    clip = service.create(owner, pattern.id, **BOX, title="Yardage")
    service.delete(owner, pattern.id, clip.id)

    with pytest.raises(ClipNotFoundError):
        service.rename(owner, pattern.id, clip.id, "Back again")


# --- Clip drawing snapshots ------------------------------------------------------


def _line(
    db: Session,
    pattern_id: int,
    *,
    page: int = 2,
    points: list[list[float]] | None = None,
    color: str = "#cc0033",
    deleted: bool = False,
) -> Stroke:
    stroke = Stroke(
        pattern_id=pattern_id,
        page_number=page,
        points=points if points is not None else [[0.2, 0.3], [0.3, 0.35]],
        color=color,
        width=0.004,
        is_deleted=deleted,
    )
    db.add(stroke)
    db.flush()
    return stroke


def test_clip_snapshots_visible_lines_on_its_page_in_drawing_order(
    service: ClipService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    first = _line(db_session, pattern.id, color="#ff0000")
    second = _line(db_session, pattern.id, color="#0000ff")
    _line(db_session, pattern.id, page=1, color="#000000")
    _line(db_session, pattern.id, deleted=True, color="#00ff00")
    _line(db_session, pattern.id, points=[[0.8, 0.8]], color="#ffff00")

    clip = service.create(owner, pattern.id, **BOX, title="Marked directions")

    assert clip.annotation_strokes == [
        {"points": first.points, "color": "#ff0000", "width": first.width},
        {"points": second.points, "color": "#0000ff", "width": second.width},
    ]
    assert service.get(owner, pattern.id, clip.id).annotation_strokes == clip.annotation_strokes


def test_crossing_stroke_and_dot_touching_edge_are_included(
    service: ClipService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    crossing = _line(db_session, pattern.id, points=[[0.0, 0.3], [0.9, 0.3]])
    dot = _line(db_session, pattern.id, points=[[0.599, 0.3]], color="#0000ff")

    clip = service.create(owner, pattern.id, **BOX, title=None)

    assert [ink["points"] for ink in clip.annotation_strokes] == [crossing.points, dot.points]


def test_erasing_or_adding_strokes_does_not_rewrite_an_existing_clip(
    service: ClipService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    old = _line(db_session, pattern.id)
    first = service.create(owner, pattern.id, **BOX, title=None)
    old.points[0][0] = 0.95  # In-memory changes to the original must not rewrite the snapshot.
    old.is_deleted = True
    _line(db_session, pattern.id, color="#00dd00")
    db_session.flush()
    second = service.create(owner, pattern.id, **BOX, title=None)

    old_snapshot = service.get(owner, pattern.id, first.id).annotation_strokes
    assert [ink["color"] for ink in old_snapshot] == ["#cc0033"]
    assert [ink["color"] for ink in second.annotation_strokes] == ["#00dd00"]


def test_plain_clip_has_an_empty_annotation_snapshot(
    service: ClipService, owner: User, pattern: Pattern
) -> None:
    assert service.create(owner, pattern.id, **BOX, title=None).annotation_strokes == []
