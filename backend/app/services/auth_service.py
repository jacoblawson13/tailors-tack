"""Account rules: sign-up, sign-in, sign-out, and resolving who is signed in.

No HTTP here: this layer raises domain errors and returns plain objects.
Format rules (password complexity, username characters) are schema
validation and live in app.schemas.auth; this layer owns the rules that need
the database (uniqueness) or secrets (credentials, sessions).
"""

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.errors import (
    AuthenticationError,
    EmailTakenError,
    InvalidCredentialsError,
    UsernameTakenError,
)
from app.core.security import PasswordHasher, generate_session_token, hash_session_token
from app.models.types import utc_now
from app.models.user import User
from app.models.user_session import UserSession
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository


@dataclass(frozen=True)
class SignedIn:
    user: User
    # The raw token. Returned once so the API layer can put it in a cookie; never stored.
    token: str


class AuthService:
    def __init__(self, db: Session, hasher: PasswordHasher) -> None:
        self._db = db
        self._hasher = hasher
        self._users = UserRepository(db)
        self._sessions = SessionRepository(db)

    def sign_up(self, *, username: str, email: str, password: str) -> SignedIn:
        """Create an account and sign it in. Usernames and emails are unique, ignoring case."""
        if self._users.get_by_username(username) is not None:
            raise UsernameTakenError(f"The username '{username}' is already taken.")
        if self._users.get_by_email(email) is not None:
            raise EmailTakenError("An account with that email already exists.")

        user = self._users.add(
            User(username=username, email=email.lower(), password_hash=self._hasher.hash(password))
        )
        token = self._start_session(user)
        self._db.commit()
        return SignedIn(user=user, token=token)

    def sign_in(self, *, identifier: str, password: str) -> SignedIn:
        """`identifier` is a username or an email. A value containing '@' is treated as email.

        Unknown user and wrong password raise the same error, so the response
        does not reveal which accounts exist.
        """
        user = (
            self._users.get_by_email(identifier)
            if "@" in identifier
            else self._users.get_by_username(identifier)
        )

        if user is None:
            # Spend the same time an Argon2 check would, so response timing
            # does not reveal whether the account exists.
            self._hasher.hash(password)
            raise InvalidCredentialsError("Username, email, or password is incorrect.")

        valid, updated_hash = self._hasher.verify_and_update(password, user.password_hash)
        if not valid:
            raise InvalidCredentialsError("Username, email, or password is incorrect.")
        if updated_hash is not None:
            # Hashing settings changed since this password was stored; upgrade it now.
            user.password_hash = updated_hash

        token = self._start_session(user)
        self._db.commit()
        return SignedIn(user=user, token=token)

    def current_session(self, token: str | None) -> UserSession:
        """The active session for this token, or AuthenticationError."""
        if not token:
            raise AuthenticationError("You are not signed in.")
        user_session = self._sessions.get_active_by_token_hash(hash_session_token(token))
        if user_session is None:
            raise AuthenticationError("Your session has ended. Please sign in again.")
        return user_session

    def sign_out(self, token: str | None) -> None:
        """End the session for this token. Signing out twice is not an error."""
        if not token:
            return
        user_session = self._sessions.get_active_by_token_hash(hash_session_token(token))
        if user_session is None:
            return
        self._sessions.revoke(user_session, at=utc_now())
        self._db.commit()

    def _start_session(self, user: User) -> str:
        token = generate_session_token()
        self._sessions.add(UserSession(user_id=user.id, token_hash=hash_session_token(token)))
        return token
