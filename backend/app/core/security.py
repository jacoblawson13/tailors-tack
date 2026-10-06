"""Password hashing and session tokens. No HTTP, no database.

Passwords: Argon2id through pwdlib. Session tokens: 256 random bits from the
`secrets` module. The database stores only a SHA-256 digest of each token, so a
leaked database cannot be used to sign in as anyone.
"""

import hashlib
import secrets
from typing import Protocol

from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher


class PasswordHasher(Protocol):
    """The two operations the auth service needs. pwdlib.PasswordHash satisfies this."""

    def hash(self, password: str | bytes, *, salt: bytes | None = None) -> str: ...

    def verify_and_update(
        self, password: str | bytes, hash: str | bytes
    ) -> tuple[bool, str | None]: ...


def default_password_hasher() -> PasswordHasher:
    """Argon2id with pwdlib's recommended (OWASP-aligned) cost settings."""
    return PasswordHash((Argon2Hasher(),))


def generate_session_token() -> str:
    """URL-safe random token, 32 bytes (256 bits) of entropy."""
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    """Tokens are already high-entropy, so a fast hash is correct here (unlike passwords)."""
    return hashlib.sha256(token.encode()).hexdigest()
