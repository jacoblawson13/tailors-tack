from pathlib import Path

from sqlalchemy import text

from app.core.database import build_engine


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
