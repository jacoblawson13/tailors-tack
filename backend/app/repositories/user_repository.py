from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.user import User


class UserRepository:
    """Data access for users. No business rules: callers decide what a result means."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def add(self, user: User) -> User:
        self._db.add(user)
        self._db.flush()
        return user

    def get_by_username(self, username: str) -> User | None:
        """Case-insensitive: 'Sarah' and 'sarah' are the same username."""
        statement = select(User).where(func.lower(User.username) == username.lower())
        return self._db.scalars(statement).one_or_none()

    def get_by_email(self, email: str) -> User | None:
        statement = select(User).where(User.email == email.lower())
        return self._db.scalars(statement).one_or_none()
