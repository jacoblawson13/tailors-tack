from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

BOX: dict[str, Any] = {"page_number": 1, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.25}


@pytest.fixture
async def pattern_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


def _boards(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/whiteboards"


async def _board_id(client: httpx.AsyncClient, pattern_id: int) -> int:
    response = await client.get(_boards(pattern_id))
    return int(response.json()["items"][0]["id"])


async def _clip_id(client: httpx.AsyncClient, pattern_id: int) -> int:
    response = await client.post(f"/api/v1/patterns/{pattern_id}/clips", json=BOX)
    return int(response.json()["id"])


def _item(pattern_id: int, board_id: int, clip_id: int) -> str:
    return f"{_boards(pattern_id)}/{board_id}/items/{clip_id}"


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- GET /patterns/{id}/whiteboards ------------------------------------------------


async def test_list_returns_the_patterns_clips_board(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await client.get(_boards(pattern_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert (data["total"], data["page"], data["page_size"]) == (1, 1, 25)
    [board] = data["items"]
    assert set(board) == {"id", "pattern_id", "name", "created_at"}
    assert (board["name"], board["pattern_id"]) == ("Clips", pattern_id)


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"sort": "pattern_id"}, "query.sort"),
        ({"page": 0}, "query.page"),
        ({"page_size": 101}, "query.page_size"),
        ({"q": "x" * 201}, "query.q"),
    ],
)
async def test_list_rejects_bad_query_params_with_422(
    client: httpx.AsyncClient, pattern_id: int, params: dict[str, object], field: str
) -> None:
    response = await client.get(_boards(pattern_id), params=params)

    assert response.status_code == 422
    assert response.json()["detail"].startswith(f"{field}:")


async def test_list_for_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _switch_to_new_user(client)

    response = await client.get(_boards(pattern_id))

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get(_boards(1))

    assert response.status_code == 401


# --- GET /patterns/{id}/whiteboards/{board_id} -------------------------------------


async def test_read_board_lists_moved_clips_with_their_spots(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    moved, _never_moved = await _clip_id(client, pattern_id), await _clip_id(client, pattern_id)
    await client.put(_item(pattern_id, board_id, moved), json={"x": 320, "y": 48})

    response = await client.get(f"{_boards(pattern_id)}/{board_id}")

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"id", "pattern_id", "name", "created_at", "items"}
    assert [(i["clip_id"], i["x"], i["y"]) for i in data["items"]] == [(moved, 320, 48)]
    assert set(data["items"][0]) == {"clip_id", "x", "y", "width", "moved_at"}


async def test_read_missing_board_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    response = await client.get(f"{_boards(pattern_id)}/999999")

    assert response.status_code == 404
    assert response.json()["code"] == "whiteboard_not_found"


async def test_read_another_users_board_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    await _switch_to_new_user(client)

    response = await client.get(f"{_boards(pattern_id)}/{board_id}")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


# --- PUT /patterns/{id}/whiteboards/{board_id}/items/{clip_id} ---------------------


async def test_first_placement_returns_201_with_location(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)

    response = await client.put(_item(pattern_id, board_id, clip_id), json={"x": 10.5, "y": 0})

    assert response.status_code == 201
    assert response.headers["location"] == _item(pattern_id, board_id, clip_id)
    assert set(response.json()) == {"clip_id", "x", "y", "width", "moved_at"}
    assert (response.json()["x"], response.json()["y"]) == (10.5, 0)
    assert response.json()["width"] is None
    located = await client.get(response.headers["location"])
    assert located.status_code == 200
    assert located.json() == response.json()


async def test_moving_again_returns_200_and_the_new_spot_is_kept(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)
    await client.put(_item(pattern_id, board_id, clip_id), json={"x": 10, "y": 10})

    response = await client.put(_item(pattern_id, board_id, clip_id), json={"x": 700, "y": 90})

    assert response.status_code == 200
    assert "location" not in response.headers
    board = (await client.get(f"{_boards(pattern_id)}/{board_id}")).json()
    assert [(i["x"], i["y"]) for i in board["items"]] == [(700, 90)]


async def test_resizing_saves_the_width_and_leaving_it_out_returns_to_printed_size(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)

    resized = await client.put(
        _item(pattern_id, board_id, clip_id), json={"x": 10, "y": 10, "width": 480}
    )
    assert resized.status_code == 201
    assert resized.json()["width"] == 480
    board = (await client.get(f"{_boards(pattern_id)}/{board_id}")).json()
    assert [i["width"] for i in board["items"]] == [480]

    reset = await client.put(_item(pattern_id, board_id, clip_id), json={"x": 10, "y": 10})

    assert reset.status_code == 200
    assert reset.json()["width"] is None


@pytest.mark.parametrize(
    ("spot", "field"),
    [
        ({"x": -1, "y": 0}, "body.x"),
        ({"x": 0, "y": 100_001}, "body.y"),
        ({"x": 0}, "body.y"),
        ({"x": 0, "y": 0, "width": 0}, "body.width"),
        ({"x": 0, "y": 0, "width": 1_601}, "body.width"),
    ],
)
async def test_placement_off_the_board_returns_422(
    client: httpx.AsyncClient, pattern_id: int, spot: dict[str, float], field: str
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)

    response = await client.put(_item(pattern_id, board_id, clip_id), json=spot)

    assert response.status_code == 422
    assert response.json()["detail"].startswith(f"{field}:")


async def test_placing_a_missing_or_deleted_clip_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)
    await client.delete(f"/api/v1/patterns/{pattern_id}/clips/{clip_id}")

    deleted = await client.put(_item(pattern_id, board_id, clip_id), json={"x": 0, "y": 0})
    missing = await client.put(_item(pattern_id, board_id, 999999), json={"x": 0, "y": 0})

    assert deleted.status_code == 404
    assert deleted.json()["code"] == "clip_not_found"
    assert missing.json()["code"] == "clip_not_found"


async def test_reading_an_unplaced_clip_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)

    response = await client.get(_item(pattern_id, board_id, clip_id))

    assert response.status_code == 404
    assert response.json()["code"] == "clip_not_found"


async def test_another_user_cannot_move_her_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)
    await _switch_to_new_user(client)

    response = await client.put(_item(pattern_id, board_id, clip_id), json={"x": 0, "y": 0})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_placing_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.put(_item(1, 1, 1), json={"x": 0, "y": 0})

    assert response.status_code == 401


# --- DELETE /patterns/{id}/whiteboards/{board_id}/items/{clip_id} ------------------


async def test_removing_a_clip_returns_204_and_keeps_the_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)
    await client.put(_item(pattern_id, board_id, clip_id), json={"x": 10, "y": 20})

    response = await client.delete(_item(pattern_id, board_id, clip_id))

    assert response.status_code == 204
    assert response.content == b""
    board = (await client.get(f"{_boards(pattern_id)}/{board_id}")).json()
    assert board["items"] == []
    clip = await client.get(f"/api/v1/patterns/{pattern_id}/clips/{clip_id}")
    assert clip.status_code == 200


async def test_removing_a_clip_not_on_the_board_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)

    response = await client.delete(_item(pattern_id, board_id, clip_id))

    assert response.status_code == 404
    assert response.json()["code"] == "clip_not_found"


async def test_removing_from_a_missing_board_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    clip_id = await _clip_id(client, pattern_id)

    response = await client.delete(_item(pattern_id, 999999, clip_id))

    assert response.status_code == 404
    assert response.json()["code"] == "whiteboard_not_found"


async def test_another_user_cannot_remove_her_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    board_id = await _board_id(client, pattern_id)
    clip_id = await _clip_id(client, pattern_id)
    await client.put(_item(pattern_id, board_id, clip_id), json={"x": 0, "y": 0})
    await _switch_to_new_user(client)

    response = await client.delete(_item(pattern_id, board_id, clip_id))

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_removing_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.delete(_item(1, 1, 1))

    assert response.status_code == 401
