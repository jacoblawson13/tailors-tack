import pytest
from sqlalchemy.orm import Session

from app.core.errors import PatternNotFoundError, StrokeNotErasedError, StrokeNotFoundError
from app.models.pattern import Pattern
from app.models.stroke import Stroke, StrokeSort
from app.models.types import utc_now
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.schemas.stroke import StrokeBatchEdit, StrokeCreate
from app.services.stroke_service import StrokeService

LINE = [(0.1, 0.2), (0.3, 0.4)]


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
def service(db_session: Session) -> StrokeService:
    return StrokeService(db_session)


def _draw(service: StrokeService, owner: User, pattern: Pattern, page_number: int = 1) -> Stroke:
    return service.create(
        owner, pattern.id, page_number=page_number, points=LINE, color="#d81b60", width=0.004
    )


def _visible(service: StrokeService, owner: User, pattern: Pattern) -> list[int]:
    page = service.list(
        owner, pattern.id, page_number=None, sort=StrokeSort.CREATED_AT, page=1, page_size=25
    )
    return [s.id for s in page.items]


# --- Create ----------------------------------------------------------------------


def test_create_saves_the_line_on_its_page(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern, page_number=3)

    assert (stroke.page_number, stroke.points, stroke.color, stroke.width) == (
        3,
        [[0.1, 0.2], [0.3, 0.4]],
        "#d81b60",
        0.004,
    )
    assert _visible(service, owner, pattern) == [stroke.id]


def test_create_on_another_users_pattern_is_refused_as_not_found(
    service: StrokeService, other: User, pattern: Pattern
) -> None:
    with pytest.raises(PatternNotFoundError):
        _draw(service, other, pattern)


def test_create_on_a_pattern_in_recently_deleted_is_refused_as_not_found(
    service: StrokeService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    pattern.deleted_at = utc_now()
    db_session.commit()

    with pytest.raises(PatternNotFoundError):
        _draw(service, owner, pattern)


# --- List ------------------------------------------------------------------------


def test_list_on_another_users_pattern_is_refused_as_not_found(
    service: StrokeService, owner: User, other: User, pattern: Pattern
) -> None:
    _draw(service, owner, pattern)

    with pytest.raises(PatternNotFoundError):
        _visible(service, other, pattern)


def test_strokes_are_hidden_while_their_pattern_is_deleted_and_back_after_restore(
    service: StrokeService, db_session: Session, owner: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)

    pattern.deleted_at = utc_now()
    db_session.commit()
    with pytest.raises(PatternNotFoundError):
        _visible(service, owner, pattern)

    pattern.deleted_at = None
    db_session.commit()
    assert _visible(service, owner, pattern) == [stroke.id]


# --- Erase -----------------------------------------------------------------------


def test_erase_hides_only_that_line(service: StrokeService, owner: User, pattern: Pattern) -> None:
    erased = _draw(service, owner, pattern)
    kept = _draw(service, owner, pattern)

    service.erase(owner, pattern.id, erased.id)

    assert _visible(service, owner, pattern) == [kept.id]


def test_erase_twice_says_stroke_not_found(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)
    service.erase(owner, pattern.id, stroke.id)

    with pytest.raises(StrokeNotFoundError) as caught:
        service.erase(owner, pattern.id, stroke.id)
    assert caught.value.code == "stroke_not_found"


def test_erase_another_users_line_is_refused_and_keeps_it(
    service: StrokeService, owner: User, other: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)

    with pytest.raises(PatternNotFoundError):
        service.erase(other, pattern.id, stroke.id)
    assert _visible(service, owner, pattern) == [stroke.id]


# --- Restore (undoing the eraser) -------------------------------------------------


def test_restore_brings_back_an_erased_line(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)
    service.erase(owner, pattern.id, stroke.id)

    restored = service.restore(owner, pattern.id, stroke.id)

    assert restored.id == stroke.id
    assert _visible(service, owner, pattern) == [stroke.id]


def test_restore_of_a_line_that_was_never_erased_is_refused(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)

    with pytest.raises(StrokeNotErasedError) as caught:
        service.restore(owner, pattern.id, stroke.id)
    assert caught.value.code == "stroke_not_erased"


def test_restore_of_a_missing_line_says_stroke_not_found(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    with pytest.raises(StrokeNotFoundError):
        service.restore(owner, pattern.id, 999)


def test_restore_of_another_users_line_is_refused_and_leaves_it_erased(
    service: StrokeService, owner: User, other: User, pattern: Pattern
) -> None:
    stroke = _draw(service, owner, pattern)
    service.erase(owner, pattern.id, stroke.id)

    with pytest.raises(PatternNotFoundError):
        service.restore(other, pattern.id, stroke.id)
    assert _visible(service, owner, pattern) == []


# --- Atomic batch editing for partial erasing and undo / redo ---------------------


def test_batch_replaces_line_with_two_surviving_fragments_and_undoes_it(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    original = _draw(service, owner, pattern)
    first = [[0.1, 0.2], [0.15, 0.25]]
    second = [[0.25, 0.35], [0.3, 0.4]]
    erased, restored, created = service.batch_edit(
        owner,
        pattern.id,
        StrokeBatchEdit(
            erase_ids=[original.id],
            create=[
                StrokeCreate(page_number=1, points=first, color="#d81b60", width=0.004),
                StrokeCreate(page_number=1, points=second, color="#d81b60", width=0.004),
            ],
        ),
    )
    assert erased == [original.id] and restored == []
    assert [stroke.points for stroke in created] == [first, second]
    assert _visible(service, owner, pattern) == [s.id for s in created]

    _, restored, _ = service.batch_edit(
        owner,
        pattern.id,
        StrokeBatchEdit(erase_ids=[s.id for s in created], restore_ids=[original.id]),
    )
    assert [s.id for s in restored] == [original.id]
    assert _visible(service, owner, pattern) == [original.id]

    service.batch_edit(
        owner,
        pattern.id,
        StrokeBatchEdit(erase_ids=[original.id], restore_ids=[s.id for s in created]),
    )
    assert _visible(service, owner, pattern) == [s.id for s in created]


def test_batch_rejects_invalid_id_without_partially_erasing_other_strokes(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    original = _draw(service, owner, pattern)
    with pytest.raises(StrokeNotFoundError):
        service.batch_edit(owner, pattern.id, StrokeBatchEdit(erase_ids=[original.id, 99999]))
    assert _visible(service, owner, pattern) == [original.id]


def test_batch_refuses_to_edit_another_accounts_stroke(
    service: StrokeService, owner: User, other: User, pattern: Pattern
) -> None:
    original = _draw(service, owner, pattern)
    with pytest.raises(PatternNotFoundError):
        service.batch_edit(other, pattern.id, StrokeBatchEdit(erase_ids=[original.id]))
    assert _visible(service, owner, pattern) == [original.id]


def test_batch_refuses_same_id_on_both_sides_without_any_writes(
    service: StrokeService, owner: User, pattern: Pattern
) -> None:
    original = _draw(service, owner, pattern)
    from app.core.errors import BusinessRuleError

    with pytest.raises(BusinessRuleError):
        service.batch_edit(
            owner, pattern.id, StrokeBatchEdit(erase_ids=[original.id], restore_ids=[original.id])
        )
    assert _visible(service, owner, pattern) == [original.id]
