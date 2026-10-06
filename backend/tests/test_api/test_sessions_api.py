import httpx
import pytest

from app.api.v1.dependencies import SESSION_COOKIE
from app.core.config import Settings
from tests.conftest import VALID_PASSWORD, sign_up

pytestmark = pytest.mark.anyio


async def _sign_in(client: httpx.AsyncClient, identifier: str, password: str) -> httpx.Response:
    return await client.post(
        "/api/v1/sessions", json={"identifier": identifier, "password": password}
    )


# --- POST /api/v1/sessions -----------------------------------------------------


@pytest.mark.parametrize("identifier", ["sarah_sews", "Sarah@Example.com"])
async def test_sign_in_with_username_or_email_returns_201_and_cookie(
    client: httpx.AsyncClient, identifier: str
) -> None:
    await sign_up(client)
    client.cookies.clear()

    response = await _sign_in(client, identifier, VALID_PASSWORD)

    assert response.status_code == 201
    assert response.headers["location"] == "/api/v1/sessions/current"
    assert response.json()["username"] == "sarah_sews"
    assert set(response.json()) == {"id", "username", "email", "created_at"}
    assert SESSION_COOKIE in response.cookies
    assert (await client.get("/api/v1/users/me")).status_code == 200


async def test_sign_in_with_wrong_password_returns_401(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    client.cookies.clear()

    response = await _sign_in(client, "sarah_sews", "wrong1!")

    assert response.status_code == 401
    assert response.json() == {
        "code": "invalid_credentials",
        "detail": "Username, email, or password is incorrect.",
    }
    assert SESSION_COOKIE not in response.cookies


async def test_sign_in_for_unknown_account_gives_identical_401(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    client.cookies.clear()
    wrong_password = await _sign_in(client, "sarah_sews", "wrong1!")

    unknown_user = await _sign_in(client, "nobody", "wrong1!")

    assert unknown_user.status_code == 401
    assert unknown_user.json() == wrong_password.json()


async def test_sign_in_with_blank_identifier_returns_422(client: httpx.AsyncClient) -> None:
    response = await _sign_in(client, "   ", VALID_PASSWORD)

    assert response.status_code == 422
    assert response.json()["detail"].startswith("body.identifier:")


# --- GET /api/v1/sessions/current ----------------------------------------------


async def test_current_session_returns_start_time_and_user(client: httpx.AsyncClient) -> None:
    await sign_up(client)

    response = await client.get("/api/v1/sessions/current")

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"created_at", "user"}
    assert data["user"]["username"] == "sarah_sews"


async def test_current_session_without_cookie_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/sessions/current")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


# --- DELETE /api/v1/sessions/current (sign out) --------------------------------


async def test_sign_out_returns_204_and_expires_cookie(client: httpx.AsyncClient) -> None:
    await sign_up(client)

    response = await client.delete("/api/v1/sessions/current")

    assert response.status_code == 204
    assert response.content == b""
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f'{SESSION_COOKIE}=""') or cookie.startswith(f"{SESSION_COOKIE}=;")
    assert "Max-Age=0" in cookie
    assert (await client.get("/api/v1/users/me")).status_code == 401


async def test_old_token_is_useless_after_sign_out(client: httpx.AsyncClient) -> None:
    """Even if someone kept a copy of the cookie, the server has revoked it."""
    signed_up = await sign_up(client)
    stolen_token = signed_up.cookies[SESSION_COOKIE]
    await client.delete("/api/v1/sessions/current")

    client.cookies.set(SESSION_COOKIE, stolen_token)
    response = await client.get("/api/v1/users/me")

    assert response.status_code == 401
    assert response.json()["detail"] == "Your session has ended. Please sign in again."


async def test_sign_out_when_not_signed_in_still_returns_204(client: httpx.AsyncClient) -> None:
    response = await client.delete("/api/v1/sessions/current")

    assert response.status_code == 204


# --- Cookie security setting ---------------------------------------------------


async def test_cookie_is_marked_secure_when_setting_is_on(
    client: httpx.AsyncClient, settings: Settings
) -> None:
    object.__setattr__(settings, "session_cookie_secure", True)

    response = await sign_up(client)

    assert "Secure" in response.headers["set-cookie"]


async def test_cookie_is_not_secure_when_setting_is_off(client: httpx.AsyncClient) -> None:
    response = await sign_up(client)

    assert "Secure" not in response.headers["set-cookie"]
