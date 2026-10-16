"""Backlog 4 persistence, full-library search, filtering and ownership boundaries."""

from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio
BOX = {"page_number": 1, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.25}


async def clip(client: httpx.AsyncClient, pattern_id: int, **changes: Any) -> dict[str, Any]:
    response = await client.post(f"/api/v1/patterns/{pattern_id}/clips", json={**BOX, **changes})
    assert response.status_code == 201
    return dict(response.json())


async def test_clip_tags_persist_on_create_edit_remove(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    pid = (await upload(client)).json()["id"]
    saved = await clip(client, pid, tags=["  yardage  ", "50%_cotton"])
    path = f"/api/v1/patterns/{pid}/clips/{saved['id']}"
    assert saved["tags"] == ["yardage", "50%_cotton"]
    response = await client.put(f"{path}/tags", json={"tags": [" Instructions\t"]})
    assert response.status_code == 200
    assert response.json()["tags"] == ["Instructions"]
    assert (await client.get(path)).json()["tags"] == ["Instructions"]
    assert (await client.get(f"/api/v1/patterns/{pid}/clips")).json()["items"][0]["tags"] == [
        "Instructions"
    ]
    assert (await client.put(f"{path}/tags", json={"tags": []})).status_code == 200
    assert (await client.get(path)).json()["tags"] == []
    assert (await client.get(path)).json()["x"] == saved["x"]


@pytest.mark.parametrize("tags", [["  "], ["yardage", " YARDAGE "], [None], "yardage"])
async def test_invalid_tags_preserve_saved_tags(client: httpx.AsyncClient, tags: Any) -> None:
    await sign_up(client)
    pid = (await upload(client)).json()["id"]
    saved = await clip(client, pid, tags=["Original"])
    path = f"/api/v1/patterns/{pid}/clips/{saved['id']}"
    response = await client.put(f"{path}/tags", json={"tags": tags})
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert (await client.get(path)).json()["tags"] == ["Original"]


@pytest.mark.parametrize("q", ["  chloe  ", "ELLIOTT", "casUAL", "yardAGE"])
async def test_search_title_designer_pattern_and_clip_tags(
    client: httpx.AsyncClient, q: str
) -> None:
    await sign_up(client)
    pid = (
        await upload(
            client, title="Chloe dress", designer="Elliott Makes", designer_tags=["Casual"]
        )
    ).json()["id"]
    await clip(client, pid, tags=["yardage"])
    await upload(client, title="Unrelated", designer="Other", designer_tags=["Formal"])
    response = await client.get("/api/v1/patterns", params={"q": q})
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert [p["id"] for p in response.json()["items"]] == [pid]


async def test_cross_pattern_filter_search_and_pagination(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    a = (await upload(client, title="First", designer="Designer A")).json()["id"]
    b = (await upload(client, title="Second", designer="Designer B")).json()["id"]
    first = await clip(client, a, title="Fabric", tags=["Yardage"])
    second = await clip(client, b, title="Materials", tags=["yardage"])
    await clip(client, a, title="Wrong kind", tags=["yardage notes"])
    await clip(client, b, title="Instructions", tags=["instructions"])
    query = {"tag": "  YARDAGE\t", "page_size": 1, "sort": "created_at"}
    response = await client.get("/api/v1/clips", params=query)
    assert response.status_code == 200
    assert response.json()["total"] == 2
    assert response.json()["items"][0]["id"] == first["id"]
    data = (await client.get("/api/v1/clips", params={**query, "page": 2})).json()
    assert data["items"][0]["id"] == second["id"]
    data = (await client.get("/api/v1/clips", params={"tag": "yardage", "q": "DESIGNER B"})).json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == second["id"]
    assert (await client.get("/api/v1/clips", params={**query, "page": 3})).json()["items"] == []
    assert (await client.get("/api/v1/clips", params={"q": "  \t "})).json()["total"] == 4


@pytest.mark.parametrize("tag", ["50%_cotton", 'Use "bias"', "a\\b", "[seam]"])
async def test_search_literal_json_values(client: httpx.AsyncClient, tag: str) -> None:
    await sign_up(client)
    pid = (await upload(client, designer_tags=[tag])).json()["id"]
    saved = await clip(client, pid, tags=[tag])
    await upload(client, title="Other", designer_tags=["Something else"])
    data = (await client.get("/api/v1/patterns", params={"q": tag})).json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == pid
    data = (await client.get("/api/v1/clips", params={"q": tag, "tag": tag})).json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == saved["id"]


async def test_search_privacy_and_deleted_items(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    pid = (await upload(client, title="PrivateNeedle", designer_tags=["PrivateNeedle"])).json()[
        "id"
    ]
    saved = await clip(client, pid, title="PrivateNeedle", tags=["PrivateNeedle"])
    path = f"/api/v1/patterns/{pid}/clips/{saved['id']}"
    await client.delete(f"/api/v1/patterns/{pid}")
    assert (await client.get("/api/v1/clips", params={"q": "PrivateNeedle"})).json()["total"] == 0
    assert (await client.put(f"{path}/tags", json={"tags": ["Changed"]})).status_code == 404
    await client.post(f"/api/v1/patterns/{pid}/restore")
    assert (await client.get("/api/v1/clips", params={"tag": "PrivateNeedle"})).json()["total"] == 1
    await client.delete(path)
    assert (await client.get("/api/v1/clips", params={"tag": "PrivateNeedle"})).json()["total"] == 0
    live = await clip(client, pid, title="PrivateNeedle", tags=["PrivateNeedle"])
    live_path = f"/api/v1/patterns/{pid}/clips/{live['id']}"
    client.cookies.clear()
    await sign_up(client, username="other", email="other@example.com")
    assert (await client.get("/api/v1/patterns", params={"q": "PrivateNeedle"})).json()[
        "total"
    ] == 0
    assert (await client.get("/api/v1/clips", params={"q": "PrivateNeedle"})).json()["total"] == 0
    assert (await client.put(f"{path}/tags", json={"tags": ["Changed"]})).status_code == 404
    assert (await client.put(f"{live_path}/tags", json={"tags": ["Changed"]})).status_code == 404
    client.cookies.clear()
    assert (await client.get("/api/v1/clips")).status_code == 401
    assert (await client.put(f"{path}/tags", json={"tags": []})).status_code == 401


@pytest.mark.parametrize(
    "params",
    [{"page": 0}, {"page_size": 0}, {"page_size": 101}, {"sort": "tags"}, {"q": "x" * 201}],
)
async def test_global_clip_list_validates_query(
    client: httpx.AsyncClient, params: dict[str, Any]
) -> None:
    await sign_up(client)
    assert (await client.get("/api/v1/clips", params=params)).status_code == 422
