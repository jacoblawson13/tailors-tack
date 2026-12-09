"""Alembic migration environment.

The database URL comes from app settings (the DATABASE_URL environment
variable), not alembic.ini, so migrations and the app always agree.
The test suite overrides it programmatically to migrate a throwaway database.
"""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import Connection

import app.models  # noqa: F401 -- importing registers every model on Base.metadata
from app.core.config import get_settings
from app.core.database import Base, build_engine

config = context.config

# The test suite turns this off so Alembic does not reconfigure pytest's logging.
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name)

target_metadata = Base.metadata
# Tests pass a URL explicitly; everything else uses DATABASE_URL via app settings.
database_url = config.get_main_option("sqlalchemy.url") or get_settings().database_url


def run_migrations_offline() -> None:
    """Emit SQL to stdout instead of running it against a database."""
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def _sqlite_foreign_keys(connection: Connection, *, on: bool) -> None:
    """Batch mode rebuilds a table by dropping and renaming it. With foreign keys on,
    SQLite would treat that drop as deleting every row and cascade into child tables.

    The pragma only takes effect outside a transaction, so this runs before and
    after the migrations' own transaction.
    """
    connection.exec_driver_sql(f"PRAGMA foreign_keys={'ON' if on else 'OFF'}")
    connection.commit()


# Supabase publishes every table in the public schema through its Data API
# (PostgREST) to anyone holding the project's anon key, unless Row-Level Security
# is on. The app never uses that API: the backend connects as the tables' owner,
# and an owner is not held back by RLS. So RLS with no policies locks out the
# Data API and changes nothing for the app. It runs after every migration, so a
# table a later migration adds is locked too without anyone remembering to.
ENABLE_ROW_LEVEL_SECURITY = """
DO $$
DECLARE
    unlocked record;
BEGIN
    FOR unlocked IN
        SELECT c.relname
        FROM pg_class AS c
        JOIN pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relkind IN ('r', 'p')
          AND NOT c.relrowsecurity
    LOOP
        EXECUTE 'ALTER TABLE ' || quote_ident(unlocked.relname) || ' ENABLE ROW LEVEL SECURITY';
    END LOOP;
END
$$
"""


def run_migrations_online() -> None:
    engine = build_engine(database_url)
    with engine.connect() as connection:
        is_sqlite = connection.dialect.name == "sqlite"
        if is_sqlite:
            _sqlite_foreign_keys(connection, on=False)
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            # SQLite cannot ALTER most columns in place. Batch mode rebuilds
            # the table instead, and is harmless on PostgreSQL.
            render_as_batch=True,
        )
        with context.begin_transaction():
            context.run_migrations()
            if connection.dialect.name == "postgresql":
                connection.exec_driver_sql(ENABLE_ROW_LEVEL_SECURITY)
        if is_sqlite:
            # Nothing may point at a row that no longer exists after the rebuild.
            broken = connection.exec_driver_sql("PRAGMA foreign_key_check").all()
            if broken:
                raise RuntimeError(f"Migration left broken foreign keys: {broken}")
            _sqlite_foreign_keys(connection, on=True)
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
