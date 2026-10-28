import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ClipNotFoundError, PatternNotFoundError
from app.models.clip import Clip, ClipSort
from app.models.pattern import Pattern
from app.models.stroke import Stroke
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.stroke_repository import StrokeRepository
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


# --- Drawings copied at clip time ---------------------------------------------------


def _draw(
    db: Session,
    pattern: Pattern,
    points: list[list[float]],
    *,
    page_number: int = 2,
    width: float = 0.004,
    color: str = "#1e88e5",
) -> Stroke:
    return StrokeRepository(db).add(
        Stroke(
            pattern_id=pattern.id, page_number=page_number, points=points, color=color, width=width
        )
    )


def test_create_copies_lines_that_cross_the_box_and_no_others(
    db_session: Session, service: ClipService, owner: User, pattern: Pattern
) -> None:
    # BOX is page 2, x 0.1 to 0.6, y 0.2 to 0.45.
    _draw(db_session, pattern, [[0.0, 0.3], [0.9, 0.3]], color="#000001")  # Runs right across.
    _draw(db_session, pattern, [[0.8, 0.8], [0.9, 0.9]], color="#000002")  # Below and right.
    _draw(db_session, pattern, [[0.2, 0.3], [0.4, 0.35]], page_number=1)  # Another page.

    clip = service.create(owner, pattern.id, **BOX, title=None)

    assert clip.strokes_snapshot == [
        {"points": [[0.0, 0.3], [0.9, 0.3]], "color": "#000001", "width": 0.004}
    ]


def test_create_counts_a_thick_lines_edge_reaching_into_the_box(
    db_session: Session, service: ClipService, owner: User, pattern: Pattern
) -> None:
    # Centred 0.01 left of the box: half of 0.04 reaches in, half of 0.01 does not.
    _draw(db_session, pattern, [[0.09, 0.3]], width=0.04, color="#000001")
    _draw(db_session, pattern, [[0.09, 0.3]], width=0.01, color="#000002")

    clip = service.create(owner, pattern.id, **BOX, title=None)

    assert [line["color"] for line in clip.strokes_snapshot] == ["#000001"]


def test_create_leaves_out_erased_lines(
    db_session: Session, service: ClipService, owner: User, pattern: Pattern
) -> None:
    _draw(db_session, pattern, [[0.2, 0.3]]).is_deleted = True
    db_session.flush()

    assert service.create(owner, pattern.id, **BOX, title=None).strokes_snapshot == []


def test_the_snapshot_is_stored_and_not_redrawn_from_the_page(
    db_session: Session, service: ClipService, owner: User, pattern: Pattern
) -> None:
    line = _draw(db_session, pattern, [[0.2, 0.3], [0.4, 0.35]])
    clip = service.create(owner, pattern.id, **BOX, title=None)

    line.is_deleted = True
    _draw(db_session, pattern, [[0.3, 0.3]], color="#000000")
    db_session.commit()
    db_session.expire_all()

    reread = service.get(owner, pattern.id, clip.id)
    assert reread.strokes_snapshot == [
        {"points": [[0.2, 0.3], [0.4, 0.35]], "color": "#1e88e5", "width": 0.004}
    ]
