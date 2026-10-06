from datetime import datetime

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now
from app.models.user import User


class UserSession(Base):
    """A signed-in browser. Named UserSession to avoid confusion with SQLAlchemy's Session.

    Sessions never expire on their own (product owner requirement). Signing out
    sets `revoked_at` instead of deleting the row (soft delete). A session is active
    exactly when `revoked_at` is null; that is derived, never stored as its own column.
    """

    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # SHA-256 hex digest of the token. The raw token exists only in the browser cookie.
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime, default=None)

    user: Mapped[User] = relationship(lazy="joined")
