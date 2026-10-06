from fastapi import APIRouter, Response, status

from app.api.v1.dependencies import AuthServiceDep, CurrentUser, SettingsDep, set_session_cookie
from app.schemas.auth import SignUpRequest, UserRead
from app.schemas.common import ErrorResponse

router = APIRouter(prefix="/users", tags=["users"])


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorResponse, "description": "Username or email already taken"}},
)
def sign_up(
    body: SignUpRequest, response: Response, service: AuthServiceDep, settings: SettingsDep
) -> UserRead:
    """Create an account. The new user is signed in immediately."""
    signed_in = service.sign_up(username=body.username, email=body.email, password=body.password)
    set_session_cookie(response, signed_in.token, settings)
    response.headers["Location"] = "/api/v1/users/me"
    return UserRead.model_validate(signed_in.user)


@router.get(
    "/me",
    responses={401: {"model": ErrorResponse, "description": "Not signed in"}},
)
def read_current_user(user: CurrentUser) -> UserRead:
    """The signed-in user. The frontend calls this to learn whether anyone is signed in."""
    return UserRead.model_validate(user)
