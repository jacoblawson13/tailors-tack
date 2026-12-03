from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

BOX: dict[str, Any] = {"page_number": 2, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.25}
CLIP_FIELDS = {
    "id",
    "strokes_snapshot",
    "pattern_id",
    "project_id",
    "page_number",
    "x",
    "y",
    "width",
    "height",
    "title",
    "description",
    "tags",
    "created_at",
}


@pytest.fixture
async def pattern_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


def _clips(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/clips"


async def _create(client: httpx.AsyncClient, pattern_id: int, **changes: Any) -> httpx.Response:
    return await client.post(_clips(pattern_id), json={**BOX, **changes})


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /patterns/{id}/clips ---------------------------------------------------


async def test_create_returns_201_with_location_and_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, title="  Yardage  ")

    assert response.status_code == 201
    data = response.json()
    assert set(data) == CLIP_FIELDS
    assert response.headers["location"] == f"{_clips(pattern_id)}/{data['id']}"
    assert data["pattern_id"] == pattern_id
    assert data["title"] == "Yardage"
    assert (data["page_number"], data["x"], data["y"], data["width"], data["height"]) == (
        2,
        0.1,
        0.2,
        0.5,
        0.25,
    )


@pytest.mark.parametrize("title", [None, "", "   "])
async def test_create_without_a_title_saves_an_untitled_clip(
    client: httpx.AsyncClient, pattern_id: int, title: str | None
) -> None:
    payload = {**BOX} if title is None else {**BOX, "title": title}

    response = await client.post(_clips(pattern_id), json=payload)

    assert response.status_code == 201
    assert response.json()["title"] is None


async def test_create_allows_a_box_touching_the_bottom_right_corner(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, x=0.5, y=0.75, width=0.5, height=0.25)

    assert response.status_code == 201


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"page_number": 0}, "page_number"),
        ({"x": -0.1}, "x"),
        ({"y": 1.5}, "y"),
        ({"width": 0}, "width"),
        ({"height": -0.2}, "height"),
        ({"x": 0.6, "width": 0.5}, "right edge"),
        ({"y": 0.9, "height": 0.25}, "bottom edge"),
        ({"title": "x" * 201}, "title"),
    ],
)
async def test_create_refuses_a_box_off_the_page_with_422(
    client: httpx.AsyncClient, pattern_id: int, changes: dict[str, Any], field: str
) -> None:
    response = await _create(client, pattern_id, **changes)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert field in response.json()["detail"]


async def test_create_on_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _switch_to_new_user(client)

    response = await _create(client, pattern_id)

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_create_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    client.cookies.clear()

    response = await _create(client, pattern_id)

    assert response.status_code == 401


# --- GET /patterns/{id}/clips ----------------------------------------------------


async def test_list_returns_the_envelope_oldest_first(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, title="First")
    await _create(client, pattern_id, title="Second")

    response = await client.get(_clips(pattern_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [c["title"] for c in data["items"]] == ["First", "Second"]
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 25)
    assert set(data["items"][0]) == CLIP_FIELDS


async def test_list_keeps_clips_with_their_own_pattern(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    other_pattern = (await upload(client, title="Sarah Sweater")).json()["id"]
    await _create(client, pattern_id, title="Dress yardage")
    await _create(client, other_pattern, title="Sweater yardage")

    dress = (await client.get(_clips(pattern_id))).json()["items"]
    sweater = (await client.get(_clips(other_pattern))).json()["items"]

    assert [c["title"] for c in dress] == ["Dress yardage"]
    assert [c["title"] for c in sweater] == ["Sweater yardage"]


async def test_list_supports_q_sort_and_paging(client: httpx.AsyncClient, pattern_id: int) -> None:
    for title in ["Yardage", "Cutting layout", "Yard notes"]:
        await _create(client, pattern_id, title=title)

    response = await client.get(
        _clips(pattern_id), params={"q": "yard", "sort": "-title", "page": 1, "page_size": 1}
    )

    data = response.json()
    assert [c["title"] for c in data["items"]] == ["Yardage"]
    assert data["total"] == 2


@pytest.mark.parametrize(
    "params", [{"sort": "x"}, {"page": 0}, {"page_size": 0}, {"page_size": 101}]
)
async def test_list_refuses_bad_parameters_with_422(
    client: httpx.AsyncClient, pattern_id: int, params: dict[str, Any]
) -> None:
    response = await client.get(_clips(pattern_id), params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_list_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, title="Private")
    await _switch_to_new_user(client)

    response = await client.get(_clips(pattern_id))

    assert response.status_code == 404
    assert "Private" not in response.text


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    client.cookies.clear()

    assert (await client.get(_clips(pattern_id))).status_code == 401


# --- GET /patterns/{id}/clips/{clip_id} -------------------------------------------


async def test_read_returns_the_clip(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id, title="Yardage")).json()

    response = await client.get(f"{_clips(pattern_id)}/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


async def test_read_a_missing_clip_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    response = await client.get(f"{_clips(pattern_id)}/999")

    assert response.status_code == 404
    assert response.json()["code"] == "clip_not_found"


# --- PATCH /patterns/{id}/clips/{clip_id} ------------------------------------------


async def test_rename_returns_200_and_keeps_the_rectangle(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, title="Yardage")).json()

    response = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}", json={"title": "Fabric needed"}
    )

    assert response.status_code == 200
    assert response.json() == {**created, "title": "Fabric needed"}


async def test_rename_to_blank_makes_it_untitled(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, title="Yardage")).json()

    response = await client.patch(f"{_clips(pattern_id)}/{created['id']}", json={"title": " "})

    assert response.json()["title"] is None


async def test_rename_with_an_overlong_title_returns_422(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()

    response = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}", json={"title": "x" * 201}
    )

    assert response.status_code == 422


async def test_rename_another_users_clip_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, title="Yardage")).json()
    await _switch_to_new_user(client)

    response = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}", json={"title": "Hijacked"}
    )

    assert response.status_code == 404


async def test_rename_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    response = await client.patch(f"{_clips(pattern_id)}/{created['id']}", json={"title": "x"})

    assert response.status_code == 401


# --- DELETE /patterns/{id}/clips/{clip_id} -----------------------------------------


async def test_delete_returns_204_and_leaves_the_pattern_and_other_clips(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    gone = (await _create(client, pattern_id, title="Gone")).json()
    await _create(client, pattern_id, title="Kept")

    response = await client.delete(f"{_clips(pattern_id)}/{gone['id']}")

    assert response.status_code == 204
    assert response.content == b""
    remaining = (await client.get(_clips(pattern_id))).json()
    assert [c["title"] for c in remaining["items"]] == ["Kept"]
    assert (await client.get(f"/api/v1/patterns/{pattern_id}")).status_code == 200
    assert (await client.get(f"/api/v1/patterns/{pattern_id}/file")).status_code == 200


async def test_delete_twice_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()
    await client.delete(f"{_clips(pattern_id)}/{created['id']}")

    response = await client.delete(f"{_clips(pattern_id)}/{created['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "clip_not_found"


async def test_delete_another_users_clip_returns_404_and_keeps_it(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, title="Yardage")).json()
    await _switch_to_new_user(client)

    assert (await client.delete(f"{_clips(pattern_id)}/{created['id']}")).status_code == 404


async def test_delete_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    assert (await client.delete(f"{_clips(pattern_id)}/{created['id']}")).status_code == 401


# --- Drawings copied into a clip ------------------------------------------------


async def test_create_copies_the_lines_drawn_across_the_box(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    strokes = f"/api/v1/patterns/{pattern_id}/strokes"
    # BOX is page 2, x 0.1 to 0.6, y 0.2 to 0.45.
    across = {
        "page_number": 2,
        "points": [[0.2, 0.3], [0.4, 0.35]],
        "color": "#1e88e5",
        "width": 0.004,
    }
    await client.post(strokes, json=across)
    await client.post(strokes, json={**across, "points": [[0.8, 0.8], [0.9, 0.9]]})
    await client.post(strokes, json={**across, "page_number": 1})

    response = await _create(client, pattern_id)

    assert response.status_code == 201
    assert response.json()["strokes_snapshot"] == [
        {"points": [[0.2, 0.3], [0.4, 0.35]], "color": "#1e88e5", "width": 0.004}
    ]


async def test_the_copy_stays_as_it_was_when_lines_are_erased_or_drawn_later(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    strokes = f"/api/v1/patterns/{pattern_id}/strokes"
    line = {
        "page_number": 2,
        "points": [[0.2, 0.3], [0.4, 0.35]],
        "color": "#1e88e5",
        "width": 0.004,
    }
    drawn = (await client.post(strokes, json=line)).json()
    clip = (await _create(client, pattern_id)).json()

    await client.delete(f"{strokes}/{drawn['id']}")
    await client.post(strokes, json={**line, "color": "#000000"})
    response = await client.get(f"{_clips(pattern_id)}/{clip['id']}")

    assert response.json()["strokes_snapshot"] == clip["strokes_snapshot"]
    assert [line["color"] for line in clip["strokes_snapshot"]] == ["#1e88e5"]


# --- PATCH /patterns/{id}/clips/{clip_id}/description ---------------------------


async def test_clip_description_autosaves_arbitrarily_long_text_without_moving_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, title="Collar")).json()
    long_text = "Fold the collar carefully. " * 200
    response = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}/description", json={"description": long_text}
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["description"] == long_text
    for key in ("pattern_id", "page_number", "title", "x", "y", "width", "height"):
        assert updated[key] == created[key]
    saved = await client.get(f"{_clips(pattern_id)}/{created['id']}")
    assert saved.json()["description"] == long_text
    cleared = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}/description", json={"description": ""}
    )
    assert cleared.status_code == 200
    assert cleared.json()["description"] == ""


async def test_clip_description_requires_a_real_owned_clip(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    missing = await client.patch(
        f"{_clips(pattern_id)}/999/description", json={"description": "Missing"}
    )
    assert missing.status_code == 404
    await _switch_to_new_user(client)
    denied = await client.patch(
        f"{_clips(pattern_id)}/{created['id']}/description", json={"description": "Private"}
    )
    assert denied.status_code == 404
    client.cookies.clear()
    assert (
        await client.patch(
            f"{_clips(pattern_id)}/{created['id']}/description", json={"description": "Private"}
        )
    ).status_code == 401


# Sprint: clips are PDF-owned but may be filed under one of that PDF's projects.
async def test_clip_project_can_be_assigned_and_cleared(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created_project = await client.post(
        f"/api/v1/patterns/{pattern_id}/projects", json={"name": "Winter coat"}
    )
    assert created_project.status_code == 201
    project_id = created_project.json()["id"]
    created = await _create(client, pattern_id, title="Pocket", project_id=project_id)
    assert created.status_code == 201
    clip_id = created.json()["id"]
    assert created.json()["project_id"] == project_id

    changed = await client.patch(
        f"{_clips(pattern_id)}/{clip_id}/project", json={"project_id": None}
    )
    assert changed.status_code == 200
    assert changed.json()["project_id"] is None
    assert (await client.get(f"{_clips(pattern_id)}/{clip_id}")).json()["project_id"] is None
    reassigned = await client.patch(
        f"{_clips(pattern_id)}/{clip_id}/project", json={"project_id": project_id}
    )
    assert reassigned.status_code == 200
    assert reassigned.json()["project_id"] == project_id


async def test_clip_cannot_be_assigned_to_project_without_its_pdf(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    project_id = (
        await client.post(f"/api/v1/patterns/{pattern_id}/projects", json={"name": "Existing"})
    ).json()["id"]
    other_pattern_id = (await upload(client, title="Another PDF")).json()["id"]
    created = await _create(client, other_pattern_id, title="Other PDF clip")
    assert created.status_code == 201
    clip_id = created.json()["id"]

    invalid_new = await _create(client, other_pattern_id, project_id=project_id)
    assert invalid_new.status_code == 404
    invalid_assignment = await client.patch(
        f"{_clips(other_pattern_id)}/{clip_id}/project", json={"project_id": project_id}
    )
    assert invalid_assignment.status_code == 404
    assert (await client.get(f"{_clips(other_pattern_id)}/{clip_id}")).json()["project_id"] is None


async def test_clip_project_assignment_is_private(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    first = await _create(client, pattern_id)
    assert first.status_code == 201
    clip_id = first.json()["id"]
    await _switch_to_new_user(client)
    own_pattern_id = (await upload(client, title="New user's pattern")).json()["id"]
    other_project = (
        await client.post(f"/api/v1/patterns/{own_pattern_id}/projects", json={"name": "Other"})
    ).json()["id"]
    response = await client.patch(
        f"{_clips(pattern_id)}/{clip_id}/project", json={"project_id": other_project}
    )
    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_legacy_clip_without_project_is_still_visible(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = await _create(client, pattern_id)
    assert created.status_code == 201
    assert created.json()["project_id"] is None
    listed = await client.get(_clips(pattern_id))
    assert listed.status_code == 200
    assert listed.json()["items"][0]["project_id"] is None
