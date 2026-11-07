from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

STROKE_FIELDS = {"id", "pattern_id", "page_number", "points", "color", "width", "created_at"}
LINE = [[0.1, 0.2], [0.15, 0.22], [0.2, 0.25]]


@pytest.fixture
async def pattern_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


def _strokes(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/strokes"


def _payload(**changes: Any) -> dict[str, Any]:
    return {"page_number": 2, "points": LINE, "color": "#D81B60", "width": 0.004} | changes


async def _draw(client: httpx.AsyncClient, pattern_id: int, **changes: Any) -> httpx.Response:
    return await client.post(_strokes(pattern_id), json=_payload(**changes))


async def _ids(client: httpx.AsyncClient, pattern_id: int) -> list[int]:
    return [s["id"] for s in (await client.get(_strokes(pattern_id))).json()["items"]]


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /patterns/{id}/strokes -------------------------------------------------


async def test_create_returns_201_with_location_and_the_line(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _draw(client, pattern_id)

    assert response.status_code == 201
    data = response.json()
    assert set(data) == STROKE_FIELDS
    assert response.headers["location"] == f"{_strokes(pattern_id)}/{data['id']}"
    assert (data["pattern_id"], data["page_number"], data["points"]) == (pattern_id, 2, LINE)
    # Any colour from the picker; stored lowercase.
    assert (data["color"], data["width"]) == ("#d81b60", 0.004)


@pytest.mark.parametrize(
    "changes",
    [
        {"points": [[0.5, 0.5]]},  # a single tap is a dot
        {"points": [[0, 0], [1, 1]]},  # corner to corner
        {"points": [[0.5, 0.5]] * 10_000},  # the most points a line can have
        {"width": 0.0005},
        {"width": 0.05},
    ],
)
async def test_create_accepts_values_at_the_limits(
    client: httpx.AsyncClient, pattern_id: int, changes: dict[str, Any]
) -> None:
    response = await _draw(client, pattern_id, **changes)

    assert response.status_code == 201


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"points": []}, "points"),
        ({"points": [[0.5, 0.5]] * 10_001}, "points"),
        ({"points": [[1.01, 0.5]]}, "points"),
        ({"points": [[0.5, -0.01]]}, "points"),
        ({"points": [[0.5]]}, "points"),
        ({"color": "red"}, "color"),
        ({"color": "#12345"}, "color"),
        ({"color": "#gggggg"}, "color"),
        ({"width": 0}, "width"),
        ({"width": 0.051}, "width"),
        ({"page_number": 0}, "page_number"),
    ],
)
async def test_create_refuses_bad_input_with_422(
    client: httpx.AsyncClient, pattern_id: int, changes: dict[str, Any], field: str
) -> None:
    response = await _draw(client, pattern_id, **changes)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert field in response.json()["detail"]
    assert await _ids(client, pattern_id) == []


async def test_create_on_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _switch_to_new_user(client)

    response = await _draw(client, pattern_id)

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_create_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    client.cookies.clear()

    response = await _draw(client, pattern_id)

    assert response.status_code == 401


# --- GET /patterns/{id}/strokes --------------------------------------------------


async def test_list_returns_the_envelope_in_drawing_order(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    first = (await _draw(client, pattern_id)).json()
    second = (await _draw(client, pattern_id, color="#000000")).json()

    response = await client.get(_strokes(pattern_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 25)
    assert [s["id"] for s in data["items"]] == [first["id"], second["id"]]
    assert set(data["items"][0]) == STROKE_FIELDS


async def test_list_with_page_number_returns_only_that_pages_lines(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    on_four = (await _draw(client, pattern_id, page_number=4)).json()
    await _draw(client, pattern_id, page_number=5)

    response = await client.get(_strokes(pattern_id), params={"page_number": 4})

    assert [s["id"] for s in response.json()["items"]] == [on_four["id"]]


async def test_list_supports_sort_and_paging(client: httpx.AsyncClient, pattern_id: int) -> None:
    ids = [(await _draw(client, pattern_id)).json()["id"] for _ in range(3)]

    response = await client.get(
        _strokes(pattern_id), params={"sort": "-created_at", "page": 2, "page_size": 2}
    )

    data = response.json()
    assert [s["id"] for s in data["items"]] == [ids[0]]
    assert (data["total"], data["page"], data["page_size"]) == (3, 2, 2)


@pytest.mark.parametrize(
    "params",
    [{"sort": "color"}, {"page": 0}, {"page_size": 101}, {"page_number": 0}],
)
async def test_list_refuses_bad_parameters_with_422(
    client: httpx.AsyncClient, pattern_id: int, params: dict[str, Any]
) -> None:
    response = await client.get(_strokes(pattern_id), params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_list_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    """AT-5.8: Sewist B cannot see Sewist A's drawings."""
    await _draw(client, pattern_id)
    await _switch_to_new_user(client)

    response = await client.get(_strokes(pattern_id))

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    client.cookies.clear()

    assert (await client.get(_strokes(pattern_id))).status_code == 401


async def test_lines_follow_their_pattern_into_recently_deleted_and_back(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()

    await client.delete(f"/api/v1/patterns/{pattern_id}")
    hidden = await client.get(_strokes(pattern_id))
    await client.post(f"/api/v1/patterns/{pattern_id}/restore")

    assert hidden.status_code == 404
    assert await _ids(client, pattern_id) == [stroke["id"]]


# --- DELETE /patterns/{id}/strokes/{stroke_id} (erase) ----------------------------


async def test_erase_returns_204_and_hides_only_that_line(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    erased = (await _draw(client, pattern_id)).json()
    kept = (await _draw(client, pattern_id)).json()

    response = await client.delete(f"{_strokes(pattern_id)}/{erased['id']}")

    assert response.status_code == 204
    assert response.content == b""
    assert await _ids(client, pattern_id) == [kept["id"]]


async def test_erase_twice_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")

    response = await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "stroke_not_found"


async def test_erase_another_users_line_returns_404_and_keeps_it(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    owner_cookies = dict(client.cookies)
    await _switch_to_new_user(client)

    response = await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")

    assert response.status_code == 404
    client.cookies.clear()
    client.cookies.update(owner_cookies)
    assert await _ids(client, pattern_id) == [stroke["id"]]


async def test_erase_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    client.cookies.clear()

    response = await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")

    assert response.status_code == 401


# --- POST /patterns/{id}/strokes/{stroke_id}/restore (undo the eraser) ------------


async def test_restore_returns_200_and_the_line_is_back(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")

    response = await client.post(f"{_strokes(pattern_id)}/{stroke['id']}/restore")

    assert response.status_code == 200
    assert response.json() == stroke
    assert await _ids(client, pattern_id) == [stroke["id"]]


async def test_restore_of_a_line_that_was_never_erased_returns_409(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()

    response = await client.post(f"{_strokes(pattern_id)}/{stroke['id']}/restore")

    assert response.status_code == 409
    assert response.json() == {
        "code": "stroke_not_erased",
        "detail": f"Stroke {stroke['id']} has not been erased.",
    }


async def test_restore_of_a_missing_line_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await client.post(f"{_strokes(pattern_id)}/999/restore")

    assert response.status_code == 404
    assert response.json()["code"] == "stroke_not_found"


async def test_restore_of_another_users_line_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")
    await _switch_to_new_user(client)

    response = await client.post(f"{_strokes(pattern_id)}/{stroke['id']}/restore")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_restore_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    stroke = (await _draw(client, pattern_id)).json()
    await client.delete(f"{_strokes(pattern_id)}/{stroke['id']}")
    client.cookies.clear()

    response = await client.post(f"{_strokes(pattern_id)}/{stroke['id']}/restore")

    assert response.status_code == 401


async def test_batch_edit_is_atomic_and_supports_undo_and_redo(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    original = (await _draw(client, pattern_id)).json()
    route = _strokes(pattern_id) + "/batch"
    changed = await client.post(
        route,
        json={
            "erase_ids": [original["id"]],
            "create": [_payload(points=[[0.1, 0.2], [0.12, 0.22]])],
        },
    )
    assert changed.status_code == 200
    assert changed.json()["erased_ids"] == [original["id"]]
    [fragment] = changed.json()["created"]
    assert await _ids(client, pattern_id) == [fragment["id"]]

    undo = await client.post(
        route, json={"erase_ids": [fragment["id"]], "restore_ids": [original["id"]]}
    )
    assert undo.status_code == 200
    assert await _ids(client, pattern_id) == [original["id"]]

    redo = await client.post(
        route, json={"erase_ids": [original["id"]], "restore_ids": [fragment["id"]]}
    )
    assert redo.status_code == 200
    assert await _ids(client, pattern_id) == [fragment["id"]]


async def test_batch_edit_rejects_invalid_fragment_and_keeps_original(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    original = (await _draw(client, pattern_id)).json()
    response = await client.post(
        _strokes(pattern_id) + "/batch",
        json={
            "erase_ids": [original["id"]],
            "create": [_payload(points=[[1.2, 0.3]])],
        },
    )
    assert response.status_code == 422
    assert await _ids(client, pattern_id) == [original["id"]]


async def test_batch_edit_does_not_erase_when_a_requested_id_is_missing(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    original = (await _draw(client, pattern_id)).json()
    response = await client.post(
        _strokes(pattern_id) + "/batch",
        json={
            "erase_ids": [original["id"], 999999],
            "create": [_payload(points=[[0.3, 0.3]])],
        },
    )
    assert response.status_code == 404
    assert await _ids(client, pattern_id) == [original["id"]]


async def test_batch_edit_cannot_change_another_users_stroke(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    original = (await _draw(client, pattern_id)).json()
    await _switch_to_new_user(client)
    response = await client.post(
        _strokes(pattern_id) + "/batch", json={"erase_ids": [original["id"]]}
    )
    assert response.status_code == 404
