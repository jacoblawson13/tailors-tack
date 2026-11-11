from typing import Any

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

NOTE_FIELDS = {
    "id",
    "pattern_id",
    "project_id",
    "origin_project_name",
    "page_number",
    "body",
    "created_at",
}


@pytest.fixture
async def pattern_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


def _notes(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/notes"


async def _create(
    client: httpx.AsyncClient, pattern_id: int, body: str = "Ease the sleeve cap", page: int = 2
) -> httpx.Response:
    # A real project is required for each newly written note. Do not invent a
    # project when signed out or when accessing someone else's pattern.
    projects = await client.get(f"/api/v1/patterns/{pattern_id}/projects")
    if projects.status_code == 200 and projects.json()["items"]:
        project_id = projects.json()["items"][0]["id"]
    elif projects.status_code == 200:
        created = await client.post(
            f"/api/v1/patterns/{pattern_id}/projects", json={"name": "First make"}
        )
        assert created.status_code == 201, created.text
        project_id = created.json()["id"]
    else:
        project_id = 999
    return await client.post(
        _notes(pattern_id), json={"page_number": page, "body": body, "project_id": project_id}
    )


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /patterns/{id}/notes ---------------------------------------------------


async def test_create_returns_201_with_location_and_note(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, body="  Ease the sleeve cap  ", page=4)

    assert response.status_code == 201
    data = response.json()
    assert set(data) == NOTE_FIELDS
    assert response.headers["location"] == f"{_notes(pattern_id)}/{data['id']}"
    assert data["project_id"] is not None
    assert data["origin_project_name"] == "First make"
    assert (data["pattern_id"], data["project_id"], data["page_number"], data["body"]) == (
        pattern_id,
        data["project_id"],
        4,
        "Ease the sleeve cap",
    )


async def test_create_keeps_line_breaks_inside_the_text(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, body="Step 4:\nclip the curve first")

    assert response.json()["body"] == "Step 4:\nclip the curve first"


async def test_create_accepts_text_at_the_length_limit(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, body="x" * 2000)

    assert response.status_code == 201


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"page_number": 1, "body": ""}, "body"),
        ({"page_number": 1, "body": "   \n "}, "body"),
        ({"page_number": 1, "body": "x" * 2001}, "body"),
        ({"page_number": 1}, "body"),
        ({"page_number": 0, "body": "Hi"}, "page_number"),
        ({"body": "Hi"}, "page_number"),
    ],
)
async def test_create_refuses_bad_input_with_422(
    client: httpx.AsyncClient, pattern_id: int, payload: dict[str, Any], field: str
) -> None:
    project = (
        await client.post(
            f"/api/v1/patterns/{pattern_id}/projects", json={"name": "Validation make"}
        )
    ).json()
    response = await client.post(_notes(pattern_id), json={**payload, "project_id": project["id"]})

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


async def test_create_on_a_missing_pattern_returns_404(client: httpx.AsyncClient) -> None:
    await sign_up(client)

    response = await _create(client, 999)

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_create_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    client.cookies.clear()

    response = await _create(client, pattern_id)

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


# --- GET /patterns/{id}/notes ----------------------------------------------------


async def test_list_returns_the_envelope_oldest_first(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, body="First")
    await _create(client, pattern_id, body="Second")

    response = await client.get(_notes(pattern_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [n["body"] for n in data["items"]] == ["First", "Second"]
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 25)
    assert set(data["items"][0]) == NOTE_FIELDS


async def test_list_with_page_number_returns_only_that_pages_notes(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, body="Page 2 note", page=2)
    await _create(client, pattern_id, body="Page 3 note", page=3)

    response = await client.get(_notes(pattern_id), params={"page_number": 3})

    data = response.json()
    assert [n["body"] for n in data["items"]] == ["Page 3 note"]
    assert data["total"] == 1


async def test_list_keeps_notes_with_their_own_pattern(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    other_pattern = (await upload(client, title="Sarah Sweater")).json()["id"]
    await _create(client, pattern_id, body="Dress note")
    await _create(client, other_pattern, body="Sweater note")

    dress = (await client.get(_notes(pattern_id))).json()["items"]
    sweater = (await client.get(_notes(other_pattern))).json()["items"]

    assert [n["body"] for n in dress] == ["Dress note"]
    assert [n["body"] for n in sweater] == ["Sweater note"]


async def test_list_supports_q_sort_and_paging(client: httpx.AsyncClient, pattern_id: int) -> None:
    await _create(client, pattern_id, body="Sleeve on page 1", page=1)
    await _create(client, pattern_id, body="Hem on page 2", page=2)
    await _create(client, pattern_id, body="Sleeve on page 3", page=3)

    response = await client.get(
        _notes(pattern_id),
        params={"q": "SLEEVE", "sort": "-page_number", "page": 1, "page_size": 1},
    )

    data = response.json()
    assert [n["body"] for n in data["items"]] == ["Sleeve on page 3"]
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 1)


@pytest.mark.parametrize(
    "params",
    [{"sort": "body"}, {"page": 0}, {"page_size": 0}, {"page_size": 101}, {"page_number": 0}],
)
async def test_list_refuses_bad_parameters_with_422(
    client: httpx.AsyncClient, pattern_id: int, params: dict[str, Any]
) -> None:
    response = await client.get(_notes(pattern_id), params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_list_another_users_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, body="Private")
    await _switch_to_new_user(client)

    response = await client.get(_notes(pattern_id))

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"
    assert "Private" not in response.text


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    client.cookies.clear()

    assert (await client.get(_notes(pattern_id))).status_code == 401


async def test_notes_follow_their_pattern_into_recently_deleted_and_back(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, body="Keep me")

    await client.delete(f"/api/v1/patterns/{pattern_id}")
    hidden = await client.get(_notes(pattern_id))
    await client.post(f"/api/v1/patterns/{pattern_id}/restore")
    back = await client.get(_notes(pattern_id))

    assert hidden.status_code == 404
    assert [n["body"] for n in back.json()["items"]] == ["Keep me"]


# --- GET /patterns/{id}/notes/{note_id} -------------------------------------------


async def test_read_returns_the_note(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()

    response = await client.get(f"{_notes(pattern_id)}/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


async def test_read_a_missing_note_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    response = await client.get(f"{_notes(pattern_id)}/999")

    assert response.status_code == 404
    assert response.json()["code"] == "note_not_found"


async def test_read_another_users_note_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, body="Private")).json()
    await _switch_to_new_user(client)

    response = await client.get(f"{_notes(pattern_id)}/{created['id']}")

    assert response.status_code == 404
    assert "Private" not in response.text


async def test_read_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    assert (await client.get(f"{_notes(pattern_id)}/{created['id']}")).status_code == 401


# --- PATCH /patterns/{id}/notes/{note_id} ------------------------------------------


async def test_edit_returns_200_with_new_text_and_same_page(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, body="First try", page=4)).json()

    response = await client.patch(
        f"{_notes(pattern_id)}/{created['id']}", json={"body": " Second try worked "}
    )

    assert response.status_code == 200
    assert response.json() == {**created, "body": "Second try worked"}
    reread = (await client.get(f"{_notes(pattern_id)}/{created['id']}")).json()
    assert reread["body"] == "Second try worked"


async def test_edit_ignores_an_attempt_to_move_the_note(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, page=4)).json()

    response = await client.patch(
        f"{_notes(pattern_id)}/{created['id']}", json={"body": "Edited", "page_number": 9}
    )

    assert response.json()["page_number"] == 4


@pytest.mark.parametrize("payload", [{"body": ""}, {"body": "  "}, {"body": "x" * 2001}, {}])
async def test_edit_refuses_bad_text_with_422_and_keeps_the_note(
    client: httpx.AsyncClient, pattern_id: int, payload: dict[str, Any]
) -> None:
    created = (await _create(client, pattern_id, body="Original")).json()

    response = await client.patch(f"{_notes(pattern_id)}/{created['id']}", json=payload)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    reread = (await client.get(f"{_notes(pattern_id)}/{created['id']}")).json()
    assert reread["body"] == "Original"


async def test_edit_a_missing_note_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    response = await client.patch(f"{_notes(pattern_id)}/999", json={"body": "Hi"})

    assert response.status_code == 404
    assert response.json()["code"] == "note_not_found"


async def test_edit_another_users_note_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    await _switch_to_new_user(client)

    response = await client.patch(
        f"{_notes(pattern_id)}/{created['id']}", json={"body": "Hijacked"}
    )

    assert response.status_code == 404


async def test_edit_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    response = await client.patch(f"{_notes(pattern_id)}/{created['id']}", json={"body": "x"})

    assert response.status_code == 401


# --- DELETE /patterns/{id}/notes/{note_id} -----------------------------------------


async def test_delete_returns_204_and_leaves_the_pattern_and_other_notes(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    gone = (await _create(client, pattern_id, body="Gone")).json()
    await _create(client, pattern_id, body="Kept")

    response = await client.delete(f"{_notes(pattern_id)}/{gone['id']}")

    assert response.status_code == 204
    assert response.content == b""
    remaining = (await client.get(_notes(pattern_id))).json()
    assert [n["body"] for n in remaining["items"]] == ["Kept"]
    assert (await client.get(f"{_notes(pattern_id)}/{gone['id']}")).status_code == 404
    assert (await client.get(f"/api/v1/patterns/{pattern_id}")).status_code == 200
    assert (await client.get(f"/api/v1/patterns/{pattern_id}/file")).status_code == 200


async def test_delete_twice_returns_404(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()
    await client.delete(f"{_notes(pattern_id)}/{created['id']}")

    response = await client.delete(f"{_notes(pattern_id)}/{created['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "note_not_found"


async def test_delete_another_users_note_returns_404_and_keeps_it(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id, body="Private")).json()
    await _switch_to_new_user(client)

    assert (await client.delete(f"{_notes(pattern_id)}/{created['id']}")).status_code == 404

    client.cookies.clear()
    await client.post(
        "/api/v1/sessions", json={"identifier": "sarah_sews", "password": "knit2purl2!"}
    )
    assert (await client.get(f"{_notes(pattern_id)}/{created['id']}")).status_code == 200


async def test_delete_when_signed_out_returns_401(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    assert (await client.delete(f"{_notes(pattern_id)}/{created['id']}")).status_code == 401


async def test_new_pdf_notes_require_a_project(client: httpx.AsyncClient, pattern_id: int) -> None:
    response = await client.post(
        _notes(pattern_id), json={"page_number": 1, "body": "Need a project"}
    )
    assert response.status_code == 422
    assert "project_id" in response.json()["detail"]
    listed = await client.get(_notes(pattern_id))
    assert listed.status_code == 200
    assert listed.json()["items"] == []
