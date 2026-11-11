from pathlib import Path

from sqlalchemy import text
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.schema import CreateTable

from app.core.database import build_engine
from app.models.project import ProjectPattern


def test_sqlite_engine_enforces_foreign_keys(tmp_path: Path) -> None:
    engine = build_engine(f"sqlite:///{tmp_path / 'nested' / 'app.db'}")

    with engine.connect() as connection:
        enabled = connection.execute(text("PRAGMA foreign_keys")).scalar_one()

    assert enabled == 1
    assert (tmp_path / "nested").is_dir()
    engine.dispose()


def test_plain_postgresql_url_uses_psycopg_and_checks_connections() -> None:
    # Supabase and most hosts give out postgresql:// URLs, which SQLAlchemy reads as psycopg2.
    engine = build_engine("postgresql://user:secret@db.example.com:5432/app")

    assert engine.dialect.driver == "psycopg"
    assert engine.url.password == "secret"
    assert engine.pool._pre_ping is True
    engine.dispose()


def test_project_pattern_active_default_compiles_for_both_database_engines() -> None:
    # CI creates tables directly from SQLAlchemy metadata in PostgreSQL.
    # PostgreSQL rejects a BOOLEAN DEFAULT 1, even though SQLite permits it.
    table = ProjectPattern.__table__
    postgres_ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
    sqlite_ddl = str(CreateTable(table).compile(dialect=sqlite.dialect()))

    assert "active BOOLEAN DEFAULT true NOT NULL" in postgres_ddl
    assert "active BOOLEAN DEFAULT 1 NOT NULL" in sqlite_ddl
