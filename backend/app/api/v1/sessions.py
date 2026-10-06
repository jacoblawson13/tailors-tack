from fastapi import APIRouter, Response, status

from app.api.v1.dependencies import (
    AuthServiceDep,
    CurrentSession,
    SessionToken,
    SettingsDep,
    clear_session_cookie,
    set_session_cookie,
)
from app.schemas.auth import SessionRead, SignInRequest, UserRead
from app.schemas.common import ErrorResponse

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse, "description": "Wrong username, email, or password"}},
)
def sign_in(
    body: SignInRequest, response: Response, service: AuthServiceDep, settings: SettingsDep
) -> UserRead:
    """Sign in with a username or email plus password. Sets the session cookie."""
    signed_in = service.sign_in(identifier=body.identifier, password=body.password)
    set_session_cookie(response, signed_in.token, settings)
    response.headers["Location"] = "/api/v1/sessions/current"
    return UserRead.model_validate(signed_in.user)


@router.get(
    "/current",
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)
def read_current_session(user_session: CurrentSession) -> SessionRead:
    """This browser's session: when it started and who is signed in."""
    return SessionRead.model_validate(user_session)


@router.delete("/current", status_code=status.HTTP_204_NO_CONTENT)
def sign_out(
    response: Response, service: AuthServiceDep, settings: SettingsDep, token: SessionToken = None
) -> None:
    """Sign out this browser. Always succeeds, even if already signed out."""
    service.sign_out(token)
    clear_session_cookie(response, settings)
