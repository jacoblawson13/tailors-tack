from sqlalchemy.orm import Session

from app.models.types import utc_now
from app.models.user import User
from app.models.user_session import UserSession
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository


def _user(db: Session) -> User:
    return UserRepository(db).add(User(username="sarah", email="s@example.com", password_hash="x"))


def test_active_lookup_finds_unrevoked_session(db_session: Session) -> None:
    user = _user(db_session)
    repo = SessionRepository(db_session)
    created = repo.add(UserSession(user_id=user.id, token_hash="a" * 64))

    found = repo.get_active_by_token_hash("a" * 64)

    assert found is created
    assert found.user is user


def test_active_lookup_skips_revoked_session_but_row_remains(db_session: Session) -> None:
    user = _user(db_session)
    repo = SessionRepository(db_session)
    created = repo.add(UserSession(user_id=user.id, token_hash="b" * 64))

    repo.revoke(created, at=utc_now())

    assert repo.get_active_by_token_hash("b" * 64) is None
    assert db_session.get(UserSession, created.id) is not None  # soft delete


def test_active_lookup_returns_none_for_unknown_hash(db_session: Session) -> None:
    assert SessionRepository(db_session).get_active_by_token_hash("c" * 64) is None
