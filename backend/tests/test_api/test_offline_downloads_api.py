"""Make available offline (Sprint 4 items 7 and 8), remembered on her account so every
device she signs in on downloads the same PDFs and projects."""

from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

PATTERNS = "/api/v1/patterns"
PROJECTS = "/api/v1/projects"


@pytest.fixture
async def dress(client: httpx.AsyncClient) -> dict[str, Any]:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    data: dict[str, Any] = response.json()
    return data


async def _project(client: httpx.AsyncClient, name: str = "Winter coat") -> dict[str, Any]:
    response = await client.post(PROJECTS, json={"name": name})
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


# --- Files ---------------------------------------------------------------------


async def test_a_new_pdf_is_not_available_offline(dress: dict[str, Any]) -> None:
    assert dress["available_offline"] is False


async def test_make_a_pdf_available_offline_returns_it_turned_on(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    response = await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    assert response.status_code == 200
    assert response.json()["id"] == dress["id"]
    assert response.json()["available_offline"] is True
    read = await client.get(f"{PATTERNS}/{dress['id']}")
    assert read.json()["available_offline"] is True


async def test_making_it_available_offline_twice_returns_409(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    response = await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    assert response.status_code == 409
    assert response.json()["code"] == "already_available_offline"


async def test_remove_download_turns_it_off(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    response = await client.post(f"{PATTERNS}/{dress['id']}/remove-download")

    assert response.status_code == 200
    assert response.json()["available_offline"] is False


async def test_remove_download_of_one_not_offline_returns_409(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    response = await client.post(f"{PATTERNS}/{dress['id']}/remove-download")

    assert response.status_code == 409
    assert response.json()["code"] == "not_available_offline"


async def test_making_a_missing_pdf_available_offline_returns_404(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    for action in ("make-available-offline", "remove-download"):
        response = await client.post(f"{PATTERNS}/999/{action}")
        assert response.status_code == 404
        assert response.json()["code"] == "pattern_not_found"


async def test_someone_elses_pdf_cannot_be_made_available_offline(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")

    response = await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    assert response.status_code == 404


async def test_signed_out_cannot_make_a_pdf_available_offline(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    client.cookies.clear()

    response = await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    assert response.status_code == 401


async def test_the_library_lists_only_pdfs_available_offline_when_asked(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    other = (await upload(client, title="Wrap Top")).json()
    await client.post(f"{PATTERNS}/{dress['id']}/make-available-offline")

    on = await client.get(PATTERNS, params={"available_offline": True})
    off = await client.get(PATTERNS, params={"available_offline": False})

    assert on.status_code == 200
    assert [p["id"] for p in on.json()["items"]] == [dress["id"]]
    assert on.json()["total"] == 1
    assert [p["id"] for p in off.json()["items"]] == [other["id"]]


# --- Projects ------------------------------------------------------------------


async def test_make_a_project_available_offline_and_remove_it(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    project = await _project(client)
    assert project["available_offline"] is False

    made = await client.post(f"{PROJECTS}/{project['id']}/make-available-offline")
    assert made.status_code == 200
    assert made.json()["available_offline"] is True
    assert made.json()["path"] == []

    removed = await client.post(f"{PROJECTS}/{project['id']}/remove-download")
    assert removed.status_code == 200
    assert removed.json()["available_offline"] is False


async def test_project_transitions_refuse_a_repeat_with_409(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    project = await _project(client)

    not_on = await client.post(f"{PROJECTS}/{project['id']}/remove-download")
    await client.post(f"{PROJECTS}/{project['id']}/make-available-offline")
    again = await client.post(f"{PROJECTS}/{project['id']}/make-available-offline")

    assert not_on.status_code == 409
    assert not_on.json()["code"] == "not_available_offline"
    assert again.status_code == 409
    assert again.json()["code"] == "already_available_offline"


async def test_a_missing_project_cannot_be_made_available_offline(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    response = await client.post(f"{PROJECTS}/999/make-available-offline")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_projects_list_only_those_available_offline_when_asked(
    client: httpx.AsyncClient, dress: dict[str, Any]
) -> None:
    chosen = await _project(client, "Winter coat")
    await _project(client, "Summer top")
    await client.post(f"{PROJECTS}/{chosen['id']}/make-available-offline")

    response = await client.get(PROJECTS, params={"available_offline": True})

    assert response.status_code == 200
    assert [p["name"] for p in response.json()["items"]] == ["Winter coat"]
    assert response.json()["items"][0]["available_offline"] is True
