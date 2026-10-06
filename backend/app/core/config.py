"""Application settings read from environment variables.

We read os.environ directly instead of using pydantic-settings, because
pydantic-settings is not in the stack contract. See DECISIONS.md.
"""

import os
from dataclasses import dataclass
from functools import lru_cache

DEFAULT_DATABASE_URL = "sqlite:///./data/pattern_clipper.db"
DEFAULT_STORAGE_DIR = "./data/pdfs"


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    database_url: str
    environment: str
    # Secure cookies are only sent over HTTPS. Default on; local HTTP dev turns it off.
    session_cookie_secure: bool
    # Where uploaded PDFs live. In Docker this is a named volume.
    storage_dir: str


@lru_cache
def get_settings() -> Settings:
    return Settings(
        database_url=os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL),
        environment=os.environ.get("ENVIRONMENT", "development"),
        session_cookie_secure=_env_bool("SESSION_COOKIE_SECURE", default=True),
        storage_dir=os.environ.get("STORAGE_DIR", DEFAULT_STORAGE_DIR),
    )
