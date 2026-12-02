from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.clip import Clip
from app.models.pattern import Pattern, PatternSort
from app.models.user import User
from app.models.whiteboard import Whiteboard
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository

T0 = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def owner(db_session: Session) -> User:
    return UserRepository(db_session).add(
        User(username="sarah", email="sarah@example.com", password_hash="x")
    )


@pytest.fixture
def other(db_session: Session) -> User:
    return UserRepository(db_session).add(
        User(username="other", email="other@example.com", password_hash="x")
    )


def _add(
    db: Session,
    owner: User,
    title: str,
    designer: str | None = None,
    created_at: datetime = T0,
    deleted_at: datetime | None = None,
) -> Pattern:
    # The key must be unique; a deleted and a live pattern may share a title.
    deleted_tag = "" if deleted_at is None else f"d{int(deleted_at.timestamp())}"
    return PatternRepository(db).add(
        Pattern(
            owner_id=owner.id,
            title=title,
            designer=designer,
            file_key=f"k{title.encode().hex()}{owner.id}{deleted_tag}",
            file_size_bytes=1,
            original_filename="p.pdf",
            created_at=created_at,
            deleted_at=deleted_at,
        )
    )


def _titles(db: Session, owner: User, **kwargs: object) -> list[str]:
    defaults: dict[str, object] = {
        "q": None,
        "sort": PatternSort.TITLE,
        "page": 1,
        "page_size": 25,
    }
    defaults.update(kwargs)
    page = PatternRepository(db).list_for_owner(owner.id, **defaults)  # type: ignore[arg-type]
    return [p.title for p in page.items]


# --- Ownership -----------------------------------------------------------------


def test_list_returns_only_the_owners_patterns(
    db_session: Session, owner: User, other: User
) -> None:
    _add(db_session, owner, "Mine")
    _add(db_session, other, "Theirs")

    page = PatternRepository(db_session).list_for_owner(
        owner.id, q=None, sort=PatternSort.TITLE, page=1, page_size=25
    )

    assert [p.title for p in page.items] == ["Mine"]
    assert page.total == 1


def test_get_for_owner_cannot_see_another_owners_pattern(
    db_session: Session, owner: User, other: User
) -> None:
    theirs = _add(db_session, other, "Theirs")
    repo = PatternRepository(db_session)

    assert repo.get_for_owner(owner.id, theirs.id) is None
    assert repo.get_for_owner(other.id, theirs.id) is theirs


# --- Reading position ----------------------------------------------------------


def test_set_last_viewed_page_updates_the_owners_pattern(db_session: Session, owner: User) -> None:
    pattern = _add(db_session, owner, "Mine")
    repo = PatternRepository(db_session)

    updated = repo.set_last_viewed_page_for_owner(owner.id, pattern.id, 17)

    assert updated is pattern
    assert pattern.last_viewed_page == 17


def test_set_last_viewed_page_cannot_update_another_owners_pattern(
    db_session: Session, owner: User, other: User
) -> None:
    theirs = _add(db_session, other, "Theirs")
    repo = PatternRepository(db_session)

    updated = repo.set_last_viewed_page_for_owner(owner.id, theirs.id, 17)

    assert updated is None
    assert theirs.last_viewed_page is None


# --- Duplicate titles ----------------------------------------------------------


def test_title_exists_is_an_exact_case_sensitive_match(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Sarah Sweater")
    repo = PatternRepository(db_session)

    assert repo.title_exists_for_owner(owner.id, "Sarah Sweater") is True
    assert repo.title_exists_for_owner(owner.id, "sarah sweater") is False
    assert repo.title_exists_for_owner(owner.id, "Sarah") is False


def test_title_exists_can_leave_out_the_pattern_being_renamed(
    db_session: Session, owner: User
) -> None:
    chloe = _add(db_session, owner, "Chloe")
    _add(db_session, owner, "Sarah")
    repo = PatternRepository(db_session)

    assert repo.title_exists_for_owner(owner.id, "Chloe", except_id=chloe.id) is False
    assert repo.title_exists_for_owner(owner.id, "Sarah", except_id=chloe.id) is True


def test_database_refuses_duplicate_title_for_same_owner(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Chloe")

    with pytest.raises(IntegrityError):
        PatternRepository(db_session).add(
            Pattern(
                owner_id=owner.id,
                title="Chloe",
                file_key="different",
                file_size_bytes=1,
                original_filename="p.pdf",
            )
        )


def test_two_owners_may_use_the_same_title(db_session: Session, owner: User, other: User) -> None:
    _add(db_session, owner, "Chloe")
    _add(db_session, other, "Chloe")

    assert _titles(db_session, owner) == ["Chloe"]
    assert _titles(db_session, other) == ["Chloe"]


# --- Search --------------------------------------------------------------------


def test_q_matches_title_or_designer_ignoring_case(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Sarah Wide Sleeve Sweater", designer="Elliott Makes")
    _add(db_session, owner, "Chloe Dress", designer="Made for Mermaids")
    _add(db_session, owner, "Untitled", designer=None)

    assert _titles(db_session, owner, q="SWEATER") == ["Sarah Wide Sleeve Sweater"]
    assert _titles(db_session, owner, q="mermaid") == ["Chloe Dress"]
    assert _titles(db_session, owner, q="e") == [
        "Chloe Dress",
        "Sarah Wide Sleeve Sweater",
        "Untitled",
    ]
    assert _titles(db_session, owner, q="nothing matches") == []


@pytest.mark.parametrize(("q", "expected"), [("50%", ["50% Wool Hat"]), ("a_b", ["a_b"])])
def test_q_treats_sql_wildcards_as_literal_text(
    db_session: Session, owner: User, q: str, expected: list[str]
) -> None:
    _add(db_session, owner, "50% Wool Hat")
    _add(db_session, owner, "500 Wool Hat")
    _add(db_session, owner, "a_b")
    _add(db_session, owner, "axb")

    assert _titles(db_session, owner, q=q) == expected


def test_q_does_not_search_other_owners(db_session: Session, owner: User, other: User) -> None:
    _add(db_session, other, "Sweater")

    assert _titles(db_session, owner, q="Sweater") == []


# --- Sorting -------------------------------------------------------------------


def test_sort_by_title_ignores_case(db_session: Session, owner: User) -> None:
    for title in ["banana", "Apple", "cherry"]:
        _add(db_session, owner, title)

    assert _titles(db_session, owner, sort=PatternSort.TITLE) == ["Apple", "banana", "cherry"]
    assert _titles(db_session, owner, sort=PatternSort.TITLE_DESC) == ["cherry", "banana", "Apple"]


def test_sort_by_designer_puts_patterns_without_designer_last(
    db_session: Session, owner: User
) -> None:
    _add(db_session, owner, "No designer", designer=None)
    _add(db_session, owner, "By Zed", designer="zed")
    _add(db_session, owner, "By Amy", designer="Amy")

    assert _titles(db_session, owner, sort=PatternSort.DESIGNER) == [
        "By Amy",
        "By Zed",
        "No designer",
    ]
    assert _titles(db_session, owner, sort=PatternSort.DESIGNER_DESC) == [
        "By Zed",
        "By Amy",
        "No designer",
    ]


def test_sort_by_created_at_both_directions(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Middle", created_at=T0 + timedelta(days=1))
    _add(db_session, owner, "Oldest", created_at=T0)
    _add(db_session, owner, "Newest", created_at=T0 + timedelta(days=2))

    assert _titles(db_session, owner, sort=PatternSort.CREATED_AT) == ["Oldest", "Middle", "Newest"]
    assert _titles(db_session, owner, sort=PatternSort.CREATED_AT_DESC) == [
        "Newest",
        "Middle",
        "Oldest",
    ]


# --- Pagination ----------------------------------------------------------------


@pytest.fixture
def five(db_session: Session, owner: User) -> None:
    for title in ["A", "B", "C", "D", "E"]:
        _add(db_session, owner, title)


@pytest.mark.usefixtures("five")
@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["A", "B"]),  # first page
        (3, 2, ["E"]),  # last page, partly full
        (4, 2, []),  # past the end: empty, not an error
        (1, 1, ["A"]),  # smallest page size
        (5, 1, ["E"]),
        (1, 100, ["A", "B", "C", "D", "E"]),  # largest page size
    ],
)
def test_pagination_boundaries(
    db_session: Session, owner: User, page: int, page_size: int, expected: list[str]
) -> None:
    result = PatternRepository(db_session).list_for_owner(
        owner.id, q=None, sort=PatternSort.TITLE, page=page, page_size=page_size
    )

    assert [p.title for p in result.items] == expected
    assert result.total == 5  # total is the whole match count, whatever the page


def test_total_counts_only_search_matches(db_session: Session, owner: User) -> None:
    for title in ["Hat 1", "Hat 2", "Hat 3", "Scarf"]:
        _add(db_session, owner, title)

    result = PatternRepository(db_session).list_for_owner(
        owner.id, q="hat", sort=PatternSort.TITLE, page=1, page_size=2
    )

    assert [p.title for p in result.items] == ["Hat 1", "Hat 2"]
    assert result.total == 3


# --- Recently Deleted ----------------------------------------------------------

# A moment 30 days after T0, so T0 itself is exactly at the cutoff.
CUTOFF = T0


def test_deleted_patterns_leave_her_library(db_session: Session, owner: User) -> None:
    kept = _add(db_session, owner, "Kept")
    gone = _add(db_session, owner, "Gone", deleted_at=T0 + timedelta(days=1))
    repo = PatternRepository(db_session)

    assert _titles(db_session, owner) == ["Kept"]
    assert repo.get_for_owner(owner.id, gone.id) is None
    assert repo.get_for_owner(owner.id, kept.id) is kept
    assert repo.title_exists_for_owner(owner.id, "Gone") is False


def test_recently_deleted_lists_only_her_patterns_deleted_after_the_cutoff(
    db_session: Session, owner: User, other: User
) -> None:
    _add(db_session, owner, "Live")
    _add(db_session, owner, "Expired", deleted_at=CUTOFF)
    _add(db_session, owner, "Older", deleted_at=CUTOFF + timedelta(seconds=1))
    _add(db_session, owner, "Newer", deleted_at=CUTOFF + timedelta(days=2))
    _add(db_session, other, "Theirs", deleted_at=CUTOFF + timedelta(days=1))

    titles = _titles(db_session, owner, deleted_after=CUTOFF, sort=PatternSort.DELETED_AT_DESC)

    assert titles == ["Newer", "Older"]
    assert _titles(db_session, owner, deleted_after=CUTOFF, sort=PatternSort.DELETED_AT) == [
        "Older",
        "Newer",
    ]


def test_recently_deleted_search_and_total(db_session: Session, owner: User) -> None:
    for title in ("Chloe Dress", "Chloe Top", "Sarah Sweater"):
        _add(db_session, owner, title, deleted_at=CUTOFF + timedelta(days=1))

    page = PatternRepository(db_session).list_for_owner(
        owner.id, q="chloe", sort=PatternSort.TITLE, page=2, page_size=1, deleted_after=CUTOFF
    )

    assert page.total == 2
    assert [p.title for p in page.items] == ["Chloe Top"]


def test_get_deleted_for_owner_respects_cutoff_and_owner(
    db_session: Session, owner: User, other: User
) -> None:
    recent = _add(db_session, owner, "Recent", deleted_at=CUTOFF + timedelta(minutes=1))
    expired = _add(db_session, owner, "Expired", deleted_at=CUTOFF)
    live = _add(db_session, owner, "Live")
    repo = PatternRepository(db_session)

    assert repo.get_deleted_for_owner(owner.id, recent.id, cutoff=CUTOFF) is recent
    assert repo.get_deleted_for_owner(owner.id, expired.id, cutoff=CUTOFF) is None
    assert repo.get_deleted_for_owner(owner.id, live.id, cutoff=CUTOFF) is None
    assert repo.get_deleted_for_owner(other.id, recent.id, cutoff=CUTOFF) is None


def test_list_expired_covers_every_user_and_nothing_newer(
    db_session: Session, owner: User, other: User
) -> None:
    _add(db_session, owner, "Live")
    _add(db_session, owner, "Recent", deleted_at=CUTOFF + timedelta(seconds=1))
    mine = _add(db_session, owner, "Mine", deleted_at=CUTOFF)
    theirs = _add(db_session, other, "Theirs", deleted_at=CUTOFF - timedelta(days=3))

    assert PatternRepository(db_session).list_expired(cutoff=CUTOFF) == [mine, theirs]


def test_delete_removes_the_row_with_its_clips_and_whiteboard(
    db_session: Session, owner: User
) -> None:
    pattern = _add(db_session, owner, "Chloe")
    db_session.add(Whiteboard(pattern_id=pattern.id, name="Clips"))
    db_session.add(Clip(pattern_id=pattern.id, page_number=1, x=0, y=0, width=0.5, height=0.5))
    db_session.flush()

    PatternRepository(db_session).delete(pattern)

    for model in (Pattern, Clip, Whiteboard):
        assert db_session.scalar(select(func.count()).select_from(model)) == 0


def test_deleted_pattern_does_not_hold_its_title(db_session: Session, owner: User) -> None:
    _add(db_session, owner, "Chloe", deleted_at=T0)
    _add(db_session, owner, "Chloe")

    assert _titles(db_session, owner) == ["Chloe"]


# --- Make available offline (Sprint 4 item 8) ----------------------------------------


def test_list_keeps_only_patterns_available_offline_or_only_those_not(
    db_session: Session, owner: User, other: User
) -> None:
    _add(db_session, owner, "Chosen").available_offline = True
    _add(db_session, owner, "Not chosen")
    _add(db_session, other, "Someone else's").available_offline = True
    db_session.commit()

    assert _titles(db_session, owner, available_offline=True) == ["Chosen"]
    assert _titles(db_session, owner, available_offline=False) == ["Not chosen"]
    assert _titles(db_session, owner) == ["Chosen", "Not chosen"]
