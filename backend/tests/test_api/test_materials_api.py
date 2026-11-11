"""Patch 3: each active filing has independent, durable ordered materials."""

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio


async def _prepare(client: httpx.AsyncClient) -> tuple[int, int, int]:
    await sign_up(client)
    pattern = (await upload(client, title="Seam guide")).json()["id"]
    a = (await client.post("/api/v1/projects", json={"name": "Project A"})).json()["id"]
    b = (await client.post("/api/v1/projects", json={"name": "Project B"})).json()["id"]
    for project in (a, b):
        response = await client.post(
            f"/api/v1/projects/{project}/patterns",
            json={"pattern_id": pattern, "size": "14" if project == a else "16"},
        )
        assert response.status_code == 201
    return pattern, a, b


async def test_materials_are_independent_and_preserve_order(client: httpx.AsyncClient) -> None:
    pattern, a, b = await _prepare(client)
    response = await client.put(
        f"/api/v1/projects/{a}/patterns/{pattern}/materials",
        json={
            "material_notes": "Preshrink first",
            "materials": [
                {"name": "Wool", "quantity": "2 1/2", "unit": "yards"},
                {"name": "Zipper", "quantity": None, "unit": None},
            ],
        },
    )
    assert response.status_code == 200
    changed = response.json()
    assert changed["size"] == "14"
    assert changed["material_notes"] == "Preshrink first"
    assert [(m["name"], m["quantity"], m["unit"], m["position"]) for m in changed["materials"]] == [
        ("Wool", "2 1/2", "yards", 0),
        ("Zipper", None, None, 1),
    ]
    other = (await client.get(f"/api/v1/projects/{b}/patterns/{pattern}")).json()
    assert (other["size"], other["material_notes"], other["materials"]) == ("16", "", [])
    on_pdf = (await client.get(f"/api/v1/patterns/{pattern}/projects")).json()["items"]
    assert next(p for p in on_pdf if p["id"] == a)["material_notes"] == "Preshrink first"


async def test_unfile_and_refile_restore_size_and_materials(client: httpx.AsyncClient) -> None:
    pattern, a, _ = await _prepare(client)
    endpoint = f"/api/v1/projects/{a}/patterns/{pattern}"
    await client.put(
        endpoint + "/materials",
        json={
            "material_notes": "Keep these notes",
            "materials": [{"name": "Cotton", "quantity": "3", "unit": "m"}],
        },
    )
    assert (await client.delete(endpoint)).status_code == 204
    assert (await client.get(endpoint)).status_code == 404
    assert (await client.get(f"/api/v1/projects/{a}")).json()["pattern_count"] == 0
    assert (await client.get(f"/api/v1/projects/{a}/patterns")).json()["total"] == 0
    restored = await client.post(
        f"/api/v1/projects/{a}/patterns", json={"pattern_id": pattern, "size": "OVERRIDE"}
    )
    assert restored.status_code == 201
    saved = restored.json()
    assert saved["size"] == "14"
    assert saved["material_notes"] == "Keep these notes"
    assert [(m["name"], m["quantity"], m["unit"]) for m in saved["materials"]] == [
        ("Cotton", "3", "m")
    ]


async def test_materials_validate_and_do_not_modify_on_error(client: httpx.AsyncClient) -> None:
    pattern, a, _ = await _prepare(client)
    endpoint = f"/api/v1/projects/{a}/patterns/{pattern}/materials"
    response = await client.put(
        endpoint,
        json={
            "material_notes": "Important",
            "materials": [{"name": "   ", "quantity": "2", "unit": "m"}],
        },
    )
    assert response.status_code == 422
    unchanged = (await client.get(f"/api/v1/projects/{a}/patterns/{pattern}")).json()
    assert unchanged["materials"] == []
    assert unchanged["material_notes"] == ""


async def test_materials_are_private_and_require_active_filing(client: httpx.AsyncClient) -> None:
    pattern, a, _ = await _prepare(client)
    endpoint = f"/api/v1/projects/{a}/patterns/{pattern}/materials"
    client.cookies.clear()
    response = await client.put(endpoint, json={"material_notes": "bad", "materials": []})
    assert response.status_code == 401
    await sign_up(client, username="stranger", email="stranger@example.com")
    response = await client.put(endpoint, json={"material_notes": "bad", "materials": []})
    assert response.status_code == 404
