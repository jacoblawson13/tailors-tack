from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.health import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Annotated[Session, Depends(get_db)]) -> HealthResponse:
    """Liveness and database check. Docker Compose's healthcheck calls this."""
    db.execute(text("SELECT 1"))
    return HealthResponse(status="ok", database="ok")
