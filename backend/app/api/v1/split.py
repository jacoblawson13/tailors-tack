"""PDF splitting endpoints, requiring a verified signed-in account."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.v1.dependencies import (
    CurrentUser,
    get_file_store,
    get_max_upload_bytes,
)
from app.core.database import get_db
from app.repositories.file_store import FileStore
from app.schemas.split import SplitRequest, SplitResult
from app.services.pdf_split_service import PdfSplitService

router = APIRouter(prefix="/patterns", tags=["patterns"])


def get_split_service(
    db: Annotated[Session, Depends(get_db)],
    store: Annotated[FileStore, Depends(get_file_store)],
    max_bytes: Annotated[int, Depends(get_max_upload_bytes)],
) -> PdfSplitService:
    return PdfSplitService(db, store, max_bytes)


SplitServiceDep = Annotated[PdfSplitService, Depends(get_split_service)]


@router.post("/{pattern_id}/split", status_code=status.HTTP_201_CREATED)
def split_pattern(
    pattern_id: int,
    body: SplitRequest,
    user: CurrentUser,
    service: SplitServiceDep,
) -> SplitResult:
    """Create independent PDFs; replace originals only after a complete successful copy."""
    return service.split(user, pattern_id, body)
