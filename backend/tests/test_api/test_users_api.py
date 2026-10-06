import httpx
import pytest

from app.api.v1.dependencies import SESSION_COOKIE
from tests.conftest import VALID_PASSWORD, sign_up

pytestmark = pytest.mark.anyio


# --- POST /api/v1/users ---------------------------------------------------------


async def test_sign_up_returns_201_user_location_and_session_cookie(
    client: httpx.AsyncClient,
) -> None:
    response = await sign_up(client)

    assert response.status_code == 201
    assert response.headers["location"] == "/api/v1/users/me"
    data = response.json()
    assert set(data) == {"id", "username", "email", "created_at"}  # never the password hash
    assert data["username"] == "sarah_sews"
    assert data["email"] == "sarah@example.com"
    assert data["created_at"].endswith(("Z", "+00:00"))

    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{SESSION_COOKIE}=")
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert "Path=/" in cookie


async def test_sign_up_leaves_the_new_user_signed_in(client: httpx.AsyncClient) -> None:
    await sign_up(client)

    me = await client.get("/api/v1/users/me")

    assert me.status_code == 200
    assert me.json()["username"] == "sarah_sews"


async def test_sign_up_with_taken_username_returns_409(client: httpx.AsyncClient) -> None:
    await sign_up(client, username="sarah_sews", email="one@example.com")

    response = await sign_up(client, username="SARAH_SEWS", email="two@example.com")

    assert response.status_code == 409
    assert response.json() == {
        "code": "username_taken",
        "detail": "The username 'SARAH_SEWS' is already taken.",
    }


async def test_sign_up_with_taken_email_returns_409(client: httpx.AsyncClient) -> None:
    await sign_up(client, username="first", email="sarah@example.com")

    response = await sign_up(client, username="second", email="Sarah@Example.com")

    assert response.status_code == 409
    assert response.json()["code"] == "email_taken"


@pytest.mark.parametrize(
    ("password", "expected"),
    [
        ("12345!", "Password must include a letter."),
        ("knitting!", "Password must include a number."),
        ("knit2purl2", "Password must include a special character."),
        ("knit 2 purl", "Password must include a special character."),  # a space is not special
        ("", "Password must include a letter, a number, a special character."),
    ],
)
async def test_sign_up_rejects_password_breaking_rules_with_422(
    client: httpx.AsyncClient, password: str, expected: str
) -> None:
    response = await sign_up(client, password=password)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert response.json()["detail"].startswith("body.password:")
    assert expected in response.json()["detail"]


@pytest.mark.parametrize("password", ["a1!", "Ünïcødé9§", "x" * 5000 + "1!"])
async def test_sign_up_accepts_any_length_password_meeting_rules(
    client: httpx.AsyncClient, password: str
) -> None:
    """No minimum and no maximum length (product owner decision)."""
    response = await sign_up(client, password=password)

    assert response.status_code == 201


@pytest.mark.parametrize("username", ["ab", "x" * 31, "has space", "sarah@home", "emoji😀"])
async def test_sign_up_rejects_malformed_username_with_422(
    client: httpx.AsyncClient, username: str
) -> None:
    response = await sign_up(client, username=username)

    assert response.status_code == 422
    assert response.json()["detail"].startswith("body.username:")


@pytest.mark.parametrize("email", ["no-at-sign", "two@@example.com", "nodot@example", "a b@c.com"])
async def test_sign_up_rejects_malformed_email_with_422(
    client: httpx.AsyncClient, email: str
) -> None:
    response = await sign_up(client, email=email)

    assert response.status_code == 422
    assert response.json()["detail"].startswith("body.email:")


async def test_sign_up_rejects_unknown_fields_with_422(client: httpx.AsyncClient) -> None:
    response = await client.post(
        "/api/v1/users",
        json={
            "username": "sarah_sews",
            "email": "sarah@example.com",
            "password": VALID_PASSWORD,
            "is_admin": True,
        },
    )

    assert response.status_code == 422


# --- GET /api/v1/users/me ------------------------------------------------------


async def test_current_user_without_session_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/users/me")

    assert response.status_code == 401
    assert response.json() == {"code": "not_authenticated", "detail": "You are not signed in."}


async def test_current_user_with_forged_cookie_returns_401(client: httpx.AsyncClient) -> None:
    client.cookies.set(SESSION_COOKIE, "forged-token")

    response = await client.get("/api/v1/users/me")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"
