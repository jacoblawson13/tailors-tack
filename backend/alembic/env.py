"""Alembic migration environment.

The database URL comes from app settings (the DATABASE_URL environment
variable), not alembic.ini, so migrations and the app always agree.
The test suite overrides it programmatically to migrate a throwaway database.
"""

from logging.config import fileConfig

from alembic import context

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


def run_migrations_online() -> None:
    engine = build_engine(database_url)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            # SQLite cannot ALTER most columns in place. Batch mode rebuilds
            # the table instead, and is harmless on PostgreSQL.
            render_as_batch=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
