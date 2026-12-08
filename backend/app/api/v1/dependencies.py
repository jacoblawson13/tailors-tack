"""Shared FastAPI dependencies: services, the session cookie, and the current user."""

from typing import Annotated

from fastapi import Cookie, Depends, Response
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import PasswordHasher, default_password_hasher
from app.models.user import User
from app.models.user_session import UserSession
from app.repositories.file_store import FileStore, build_file_store
from app.services.auth_service import AuthService
from app.services.checklist_service import ChecklistService
from app.services.clip_service import ClipService
from app.services.note_service import NoteService
from app.services.pattern_group_service import PatternGroupService
from app.services.pattern_service import MAX_UPLOAD_BYTES, PatternService
from app.services.print_service import PrintService
from app.services.project_photo_service import ProjectPhotoService
from app.services.project_service import ProjectService
from app.services.stroke_service import StrokeService
from app.services.whiteboard_service import WhiteboardService

SESSION_COOKIE = "pc_session"
# Chrome caps cookie lifetime at 400 days. Sessions never expire on the server;
# see DECISIONS.md for what happens when the browser cookie itself expires.
SESSION_COOKIE_MAX_AGE = 400 * 24 * 60 * 60

_default_hasher = default_password_hasher()


def get_password_hasher() -> PasswordHasher:
    return _default_hasher


def get_auth_service(
    db: Annotated[Session, Depends(get_db)],
    hasher: Annotated[PasswordHasher, Depends(get_password_hasher)],
) -> AuthService:
    return AuthService(db, hasher)


SessionToken = Annotated[str | None, Cookie(alias=SESSION_COOKIE, include_in_schema=False)]
AuthServiceDep = Annotated[AuthService, Depends(get_auth_service)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_current_session(service: AuthServiceDep, token: SessionToken = None) -> UserSession:
    """The caller's active session. Raises 401 if they are not signed in."""
    return service.current_session(token)


CurrentSession = Annotated[UserSession, Depends(get_current_session)]


def get_current_user(user_session: CurrentSession) -> User:
    """Use on any endpoint that requires a signed-in user. Raises 401 otherwise."""
    return user_session.user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_file_store(settings: SettingsDep) -> FileStore:
    return build_file_store(settings)


def get_max_upload_bytes() -> int:
    """A dependency only so tests can lower the limit instead of uploading 100 MB."""
    return MAX_UPLOAD_BYTES


def get_pattern_service(
    db: Annotated[Session, Depends(get_db)],
    store: Annotated[FileStore, Depends(get_file_store)],
    max_upload_bytes: Annotated[int, Depends(get_max_upload_bytes)],
) -> PatternService:
    return PatternService(db, store, max_upload_bytes)


PatternServiceDep = Annotated[PatternService, Depends(get_pattern_service)]


def get_print_service(
    db: Annotated[Session, Depends(get_db)],
    store: Annotated[FileStore, Depends(get_file_store)],
) -> PrintService:
    return PrintService(db, store)


PrintServiceDep = Annotated[PrintService, Depends(get_print_service)]


def get_clip_service(db: Annotated[Session, Depends(get_db)]) -> ClipService:
    return ClipService(db)


ClipServiceDep = Annotated[ClipService, Depends(get_clip_service)]


def get_note_service(db: Annotated[Session, Depends(get_db)]) -> NoteService:
    return NoteService(db)


NoteServiceDep = Annotated[NoteService, Depends(get_note_service)]


def get_project_photo_service(
    db: Annotated[Session, Depends(get_db)],
    store: Annotated[FileStore, Depends(get_file_store)],
) -> ProjectPhotoService:
    return ProjectPhotoService(db, store)


ProjectPhotoServiceDep = Annotated[ProjectPhotoService, Depends(get_project_photo_service)]


def get_project_service(db: Annotated[Session, Depends(get_db)]) -> ProjectService:
    return ProjectService(db)


ProjectServiceDep = Annotated[ProjectService, Depends(get_project_service)]


def get_checklist_service(db: Annotated[Session, Depends(get_db)]) -> ChecklistService:
    return ChecklistService(db)


ChecklistServiceDep = Annotated[ChecklistService, Depends(get_checklist_service)]


def get_stroke_service(db: Annotated[Session, Depends(get_db)]) -> StrokeService:
    return StrokeService(db)


StrokeServiceDep = Annotated[StrokeService, Depends(get_stroke_service)]


def get_whiteboard_service(db: Annotated[Session, Depends(get_db)]) -> WhiteboardService:
    return WhiteboardService(db)


WhiteboardServiceDep = Annotated[WhiteboardService, Depends(get_whiteboard_service)]


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=SESSION_COOKIE_MAX_AGE,
        path="/",
        httponly=True,  # JavaScript cannot read it, so XSS cannot steal it
        secure=settings.session_cookie_secure,
        samesite="lax",  # not sent on cross-site POSTs, which blocks CSRF
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )


def get_pattern_group_service(db: Annotated[Session, Depends(get_db)]) -> PatternGroupService:
    return PatternGroupService(db)


PatternGroupServiceDep = Annotated[PatternGroupService, Depends(get_pattern_group_service)]
