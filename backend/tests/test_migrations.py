"""Migrations must produce exactly the schema the models describe.

If someone changes a model and forgets the migration, this fails in CI
instead of in production.
"""

from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

import app.models  # noqa: F401 -- registers every model on Base.metadata
from app.core.database import Base, build_engine

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _alembic_config(url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    config.attributes["configure_logger"] = False
    return config


def test_migrations_match_models_and_downgrade_cleanly(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'migrate.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)

    command.upgrade(config, "head")
    # Alembic and SQLAlchemy both warn that they cannot reflect the lower(username)
    # index on SQLite. Expected; it is checked by behavior below.
    with engine.connect() as connection, pytest.warns(match="expression-based index"):
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)

    assert differences == []

    # Neither autogenerate nor the inspector can see the lower(username) index on
    # SQLite, so prove it exists by behavior: a case-only duplicate must be refused.
    insert = text(
        "INSERT INTO users (username, email, password_hash, created_at) "
        "VALUES (:username, :email, 'x', '2026-01-01 00:00:00')"
    )
    with engine.begin() as connection:
        connection.execute(insert, {"username": "Sarah", "email": "one@example.com"})
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(insert, {"username": "sarah", "email": "two@example.com"})

    command.downgrade(config, "base")
    with engine.connect() as connection:
        assert set(inspect(connection).get_table_names()) == {"alembic_version"}
    engine.dispose()
