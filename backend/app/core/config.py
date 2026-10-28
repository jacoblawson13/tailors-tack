"""Application settings read from environment variables.

We read os.environ directly instead of using pydantic-settings, because
pydantic-settings is not in the stack contract. See DECISIONS.md.
"""

import os
from dataclasses import dataclass, field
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
    # Where uploaded PDFs live. In Docker this is a named volume. With the Supabase
    # store it is only a local cache, because the hosted server's disk is wiped.
    storage_dir: str
    # "local" keeps PDFs in storage_dir. "supabase" keeps them in Supabase Storage.
    file_store: str = "local"
    supabase_url: str = ""
    supabase_secret_key: str = field(default="", repr=False)
    supabase_bucket: str = "patterns"


@lru_cache
def get_settings() -> Settings:
    return Settings(
        database_url=os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL),
        environment=os.environ.get("ENVIRONMENT", "development"),
        session_cookie_secure=_env_bool("SESSION_COOKIE_SECURE", default=True),
        storage_dir=os.environ.get("STORAGE_DIR", DEFAULT_STORAGE_DIR),
        file_store=os.environ.get("FILE_STORE", "local"),
        supabase_url=os.environ.get("SUPABASE_URL", ""),
        supabase_secret_key=os.environ.get("SUPABASE_SECRET_KEY", ""),
        supabase_bucket=os.environ.get("SUPABASE_BUCKET", "patterns"),
    )
