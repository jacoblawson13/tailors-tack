from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.v1.exception_handlers import register_exception_handlers
from app.api.v1.router import api_router
from app.core.database import engine
from app.schemas.common import ErrorResponse


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Schema changes go through Alembic, never create_all, so startup has no work yet.
    yield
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
