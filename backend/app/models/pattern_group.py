from datetime import datetime

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.types import UTCDateTime, utc_now

# Same guess as a file's title, pending product owner review.
GROUP_NAME_MAX_LENGTH = 200


class PatternGroup(Base):
    """A named pattern, such as "Fall Dress", holding the files it came as.

    Sprint 5 feature 1: one pattern often comes as several PDFs (its pattern pieces,
    instructions and projector file). In the code a `Pattern` is one uploaded file,
    so the thing she calls a pattern folder is a `PatternGroup`.

    How many files it holds, and which projects it is in, are worked out from its
    files, never stored. A group whose files are all in Recently Deleted is hidden.
    """

    __tablename__ = "pattern_groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(GROUP_NAME_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utc_now)

    # Exact match, like file titles. The index also serves "her groups" queries.
    __table_args__ = (UniqueConstraint("owner_id", "name", name="uq_pattern_groups_owner_id_name"),)
