import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

import anyio
from fastapi import FastAPI

from app.api.v1.exception_handlers import register_exception_handlers
from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.models.types import utc_now
from app.repositories.file_store import build_file_store
from app.schemas.common import ErrorResponse
from app.services.pattern_service import MAX_UPLOAD_BYTES, PatternService
from app.services.project_photo_service import ProjectPhotoService
from app.services.project_service import ProjectService

logger = logging.getLogger(__name__)

# How often expired patterns are removed from Recently Deleted for good. They
# disappear from her Recently Deleted the moment their time is up either way;
# this only frees the rows and files.
CLEAN_UP_EVERY_SECONDS = 24 * 60 * 60


def remove_expired_patterns() -> int:
    """One clean-up pass over every user's Recently Deleted: patterns, then projects."""
    settings = get_settings()
    with SessionLocal() as db:
        store = build_file_store(settings)
        patterns = PatternService(db, store, MAX_UPLOAD_BYTES).remove_expired()
        # One moment for both steps, so no project expires between them and leaves
        # its finished-make photos behind in the store.
        now = utc_now()
        ProjectPhotoService(db, store).remove_files_of_expired_projects(now=now)
        return patterns + ProjectService(db).remove_expired(now=now)


async def clean_up_repeatedly(clean_up: Callable[[], int], every_seconds: float) -> None:
    """Run `clean_up` now, then every `every_seconds`, until cancelled.

    A failed pass is logged and tried again next time, so one bad file or a
    locked database never stops the clean-up for good.
    """
    while True:
        try:
            removed = await anyio.to_thread.run_sync(clean_up)
            if removed:
                logger.info("Removed %d expired item(s) from Recently Deleted", removed)
        except Exception:
            logger.exception("Recently Deleted clean-up failed; it will run again later")
        await anyio.sleep(every_seconds)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Schema changes go through Alembic, never create_all.
    clean_up = asyncio.create_task(
        clean_up_repeatedly(remove_expired_patterns, CLEAN_UP_EVERY_SECONDS)
    )
    yield
    clean_up.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await clean_up
    engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Pattern Clipper API",
        version="0.1.0",
        lifespan=lifespan,
        responses={422: {"model": ErrorResponse, "description": "Validation error"}},
    )
    register_exception_handlers(app)
    app.include_router(api_router)
    return app


app = create_app()
