"""Import every model here so Base.metadata (and Alembic) sees all tables."""

from app.models.pattern import Pattern
from app.models.user import User
from app.models.user_session import UserSession

__all__ = ["Pattern", "User", "UserSession"]
