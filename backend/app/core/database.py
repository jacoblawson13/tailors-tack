"""Database engine, session factory, and declarative base.

Synchronous SQLAlchemy on purpose: FastAPI runs sync dependencies and
endpoints in a threadpool, which is correct at this scale and simpler to test.
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, MetaData, create_engine, event
from sqlalchemy.engine.url import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

# Every constraint gets a predictable name. SQLite's batch migrations can only
# drop or alter a constraint that has a name, so this must be set from day one.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Parent class for every SQLAlchemy model. Alembic reads Base.metadata."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def build_engine(database_url: str, **engine_kwargs: Any) -> Engine:
    url = make_url(database_url)
    connect_args: dict[str, Any] = {}

    if url.drivername in {"postgres", "postgresql"}:
        # Hosts like Supabase hand out plain postgresql:// URLs. SQLAlchemy would
        # read that as psycopg2, which we do not install; we use psycopg 3.
        url = url.set(drivername="postgresql+psycopg")

    if url.get_backend_name() == "postgresql":
        # A hosted database drops idle connections (and the free web service sleeps).
        # Check each connection before use instead of failing the first request after.
        engine_kwargs.setdefault("pool_pre_ping", True)

    if url.get_backend_name() == "sqlite":
        # FastAPI's threadpool may use a connection on a different thread
        # than the one that opened it. SQLite refuses that by default.
        connect_args["check_same_thread"] = False
        if url.database and url.database != ":memory:":
            Path(url.database).parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(url, connect_args=connect_args, **engine_kwargs)

    if url.get_backend_name() == "sqlite":
        # SQLite ignores foreign keys unless asked, on every connection.
        @event.listens_for(engine, "connect")
        def _enable_sqlite_foreign_keys(dbapi_connection: Any, _record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine = build_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, always closed."""
    with SessionLocal() as session:
        yield session
