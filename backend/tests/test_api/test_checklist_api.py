"""A project's checklist through the API: status codes, shapes and error codes."""

import httpx
import pytest

from app.services.checklist_service import STARTER_STEPS
from tests.conftest import sign_up

pytestmark = pytest.mark.anyio

STEP_FIELDS = {"id", "project_id", "text", "position", "done", "done_at", "created_at"}


@pytest.fixture
async def project_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await client.post("/api/v1/projects", json={"name": "Linen dress"})
    return int(response.json()["id"])


def _steps(project_id: int) -> str:
    return f"/api/v1/projects/{project_id}/checklist-steps"


async def _items(client: httpx.AsyncClient, project_id: int) -> list[dict[str, object]]:
    response = await client.get(_steps(project_id), params={"page_size": 100})
    items: list[dict[str, object]] = response.json()["items"]
    return items


async def _id_of(client: httpx.AsyncClient, project_id: int, text: str) -> int:
    return next(int(str(s["id"])) for s in await _items(client, project_id) if s["text"] == text)


async def test_list_returns_the_starter_steps_in_the_standard_envelope(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await client.get(_steps(project_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert (data["total"], data["page"], data["page_size"]) == (len(STARTER_STEPS), 1, 25)
    assert set(data["items"][0]) == STEP_FIELDS
    assert [s["text"] for s in data["items"]] == list(STARTER_STEPS)
    assert all(s["done"] is False and s["done_at"] is None for s in data["items"])


async def test_list_takes_q_and_sort_and_refuses_an_unknown_sort(
    client: httpx.AsyncClient, project_id: int
) -> None:
    found = await client.get(_steps(project_id), params={"q": "fabric"})
    reversed_ = await client.get(_steps(project_id), params={"sort": "-position", "page_size": 1})
    bad = await client.get(_steps(project_id), params={"sort": "text"})

    assert [s["text"] for s in found.json()["items"]] == [
        "Wash and dry the fabric",
        "Cut the fabric",
    ]
    assert [s["text"] for s in reversed_.json()["items"]] == ["Press"]
    assert bad.status_code == 422


async def test_project_reads_show_progress(client: httpx.AsyncClient, project_id: int) -> None:
    await client.post(f"{_steps(project_id)}/{await _id_of(client, project_id, 'Sew')}/complete")

    one = (await client.get(f"/api/v1/projects/{project_id}")).json()
    listed = (await client.get("/api/v1/projects")).json()["items"][0]

    assert (one["steps_done"], one["steps_total"]) == (1, len(STARTER_STEPS))
    assert (listed["steps_done"], listed["steps_total"]) == (1, len(STARTER_STEPS))


async def test_add_returns_201_with_location_at_the_end(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await client.post(_steps(project_id), json={"text": "  Add buttons  "})

    assert response.status_code == 201
    step = response.json()
    assert set(step) == STEP_FIELDS
    assert step["text"] == "Add buttons"
    assert step["position"] == len(STARTER_STEPS) + 1
    assert response.headers["Location"] == f"{_steps(project_id)}/{step['id']}"
    assert (await client.get(response.headers["Location"])).json()["text"] == "Add buttons"


@pytest.mark.parametrize("text", ["", "   ", "x" * 201])
async def test_add_refuses_blank_or_too_long_text_with_422(
    client: httpx.AsyncClient, project_id: int, text: str
) -> None:
    response = await client.post(_steps(project_id), json={"text": text})

    assert response.status_code == 422
    assert set(response.json()) == {"code", "detail"}


async def test_rename_returns_200_and_refuses_blank_text(
    client: httpx.AsyncClient, project_id: int
) -> None:
    sew = await _id_of(client, project_id, "Sew")

    renamed = await client.patch(f"{_steps(project_id)}/{sew}", json={"text": "Sew bodice"})
    blank = await client.patch(f"{_steps(project_id)}/{sew}", json={"text": " "})

    assert renamed.status_code == 200
    assert renamed.json()["text"] == "Sew bodice"
    assert blank.status_code == 422


async def test_complete_then_complete_again_is_409(
    client: httpx.AsyncClient, project_id: int
) -> None:
    sew = await _id_of(client, project_id, "Sew")

    done = await client.post(f"{_steps(project_id)}/{sew}/complete")
    again = await client.post(f"{_steps(project_id)}/{sew}/complete")

    assert done.status_code == 200
    assert done.json()["done"] is True
    assert done.json()["done_at"] is not None
    assert again.status_code == 409
    assert again.json()["code"] == "step_already_done"


async def test_reopen_a_done_step_and_reopen_a_not_done_step_is_409(
    client: httpx.AsyncClient, project_id: int
) -> None:
    sew = await _id_of(client, project_id, "Sew")
    await client.post(f"{_steps(project_id)}/{sew}/complete")

    reopened = await client.post(f"{_steps(project_id)}/{sew}/reopen")
    again = await client.post(f"{_steps(project_id)}/{sew}/reopen")

    assert reopened.status_code == 200
    assert reopened.json()["done"] is False
    assert again.status_code == 409
    assert again.json()["code"] == "step_not_done"


async def test_move_returns_the_step_in_its_new_place_and_refuses_position_0(
    client: httpx.AsyncClient, project_id: int
) -> None:
    press = await _id_of(client, project_id, "Press")

    moved = await client.post(f"{_steps(project_id)}/{press}/move", json={"position": 1})
    zero = await client.post(f"{_steps(project_id)}/{press}/move", json={"position": 0})

    assert moved.status_code == 200
    assert moved.json()["position"] == 1
    assert (await _items(client, project_id))[0]["text"] == "Press"
    assert zero.status_code == 422


async def test_delete_is_204_and_the_step_is_then_404(
    client: httpx.AsyncClient, project_id: int
) -> None:
    press = await _id_of(client, project_id, "Press")

    removed = await client.delete(f"{_steps(project_id)}/{press}")
    after = await client.get(f"{_steps(project_id)}/{press}")

    assert removed.status_code == 204
    assert after.status_code == 404
    assert after.json()["code"] == "step_not_found"
    assert len(await _items(client, project_id)) == len(STARTER_STEPS) - 1


async def test_unknown_project_is_404(client: httpx.AsyncClient, project_id: int) -> None:
    response = await client.get(_steps(project_id + 999))

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_another_sewist_cannot_see_or_change_her_steps(
    client: httpx.AsyncClient, project_id: int
) -> None:
    sew = await _id_of(client, project_id, "Sew")
    client.cookies.clear()
    await sign_up(client, username="bea", email="bea@example.com")

    looked = await client.get(_steps(project_id))
    ticked = await client.post(f"{_steps(project_id)}/{sew}/complete")
    removed = await client.delete(f"{_steps(project_id)}/{sew}")

    assert [r.status_code for r in (looked, ticked, removed)] == [404, 404, 404]
    assert looked.json()["code"] == "project_not_found"


async def test_not_signed_in_is_401(client: httpx.AsyncClient, project_id: int) -> None:
    client.cookies.clear()

    response = await client.get(_steps(project_id))

    assert response.status_code == 401
