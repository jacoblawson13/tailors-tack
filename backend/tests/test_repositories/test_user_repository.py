from datetime import datetime

import pytest
from sqlalchemy.exc import IntegrityError, StatementError
from sqlalchemy.orm import Session

from app.models.user import User
from app.repositories.user_repository import UserRepository


def _add(db: Session, username: str = "Sarah_Sews", email: str = "sarah@example.com") -> User:
    return UserRepository(db).add(User(username=username, email=email, password_hash="x"))


def test_get_by_username_ignores_case(db_session: Session) -> None:
    created = _add(db_session)
    repo = UserRepository(db_session)

    assert repo.get_by_username("sarah_sews") is created
    assert repo.get_by_username("SARAH_SEWS") is created
    assert repo.get_by_username("someone_else") is None


def test_get_by_email_ignores_case(db_session: Session) -> None:
    created = _add(db_session)
    repo = UserRepository(db_session)

    assert repo.get_by_email("Sarah@Example.COM") is created
    assert repo.get_by_email("other@example.com") is None


def test_database_rejects_usernames_differing_only_by_case(db_session: Session) -> None:
    """The service checks first; this unique index is the backstop if two sign-ups race."""
    _add(db_session, username="Sarah_Sews", email="one@example.com")

    with pytest.raises(IntegrityError):
        _add(db_session, username="sarah_sews", email="two@example.com")


def test_created_at_is_timezone_aware_utc(db_session: Session) -> None:
    user = _add(db_session)
    db_session.commit()
    db_session.expire_all()

    reloaded = UserRepository(db_session).get_by_email("sarah@example.com")

    assert reloaded is not None
    assert reloaded.created_at.utcoffset() is not None
    assert reloaded.created_at.utcoffset().total_seconds() == 0  # type: ignore[union-attr]
    assert reloaded.id == user.id


def test_naive_timestamps_are_refused(db_session: Session) -> None:
    """A naive datetime has no timezone, so we cannot know it is UTC. Fail loudly."""
    user = User(
        username="sarah", email="s@example.com", password_hash="x", created_at=datetime(2026, 1, 1)
    )

    with pytest.raises(StatementError, match="naive datetime"):
        UserRepository(db_session).add(user)
