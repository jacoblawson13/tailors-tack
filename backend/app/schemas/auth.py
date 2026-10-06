"""Request and response shapes for accounts and sessions.

Format rules live here as validators, so a violation is a 422 (the request
failed schema validation). Uniqueness lives in the service and is a 409.
"""

import re
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

# Letters, digits, underscore, period, hyphen. No '@', so sign-in can tell a
# username from an email address. Length 3-30 pending product owner confirmation.
USERNAME_PATTERN = r"^[A-Za-z0-9_.-]{3,30}$"

# Deliberately loose: one '@', something before it, a dot after it.
# Real validation would need the email-validator package (not in the stack).
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Username = Annotated[str, StringConstraints(strip_whitespace=True, pattern=USERNAME_PATTERN)]


class SignUpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username = Field(examples=["sarah_sews"])
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)] = Field(
        examples=["sarah@example.com"]
    )
    # No length limits: the product owner set no minimum and no maximum.
    password: str = Field(examples=["knit2purl2!"])

    @field_validator("email")
    @classmethod
    def email_has_valid_shape(cls, value: str) -> str:
        if not _EMAIL_RE.fullmatch(value):
            raise ValueError("Enter a valid email address, like name@example.com.")
        return value.lower()

    @field_validator("password")
    @classmethod
    def password_meets_rules(cls, value: str) -> str:
        """Product owner rule: at least one letter, one number, and one special character.

        A special character is anything that is not a letter, a number, or whitespace.
        """
        missing = []
        if not any(ch.isalpha() for ch in value):
            missing.append("a letter")
        if not any(ch.isdigit() for ch in value):
            missing.append("a number")
        if not any(not ch.isalnum() and not ch.isspace() for ch in value):
            missing.append("a special character")
        if missing:
            raise ValueError(f"Password must include {', '.join(missing)}.")
        return value


class SignInRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identifier: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)] = Field(
        description="Username or email address.", examples=["sarah_sews"]
    )
    password: Annotated[str, StringConstraints(min_length=1)]


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    created_at: datetime


class SessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    created_at: datetime
    user: UserRead
