from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.user_session import UserSession


class SessionRepository:
    """Data access for sign-in sessions."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, user_session: UserSession) -> UserSession:
        self._db.add(user_session)
        self._db.flush()
        return user_session

    def get_active_by_token_hash(self, token_hash: str) -> UserSession | None:
        statement = select(UserSession).where(
            UserSession.token_hash == token_hash,
            UserSession.revoked_at.is_(None),
        )
        return self._db.scalars(statement).one_or_none()

    def revoke(self, user_session: UserSession, at: datetime) -> None:
        user_session.revoked_at = at
        self._db.flush()
