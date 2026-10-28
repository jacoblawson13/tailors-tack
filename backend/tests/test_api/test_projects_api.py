"""Projects (backlog item 7) and the notes that belong to them, through the API.

AT-7.1 to AT-7.8, as far as the backend can show them.
"""

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.models.note import Note
from app.models.project import Project, ProjectPattern
from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

PROJECT_FIELDS = {"id", "pattern_id", "name", "size", "fabric", "created_at"}


@pytest.fixture
async def pattern_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


def _projects(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/projects"


def _notes(pattern_id: int) -> str:
    return f"/api/v1/patterns/{pattern_id}/notes"


async def _create(
    client: httpx.AsyncClient,
    pattern_id: int,
    name: str = "Linen dress",
    size: str | None = "12",
    fabric: str | None = "Washed linen, olive",
) -> httpx.Response:
    return await client.post(
        _projects(pattern_id), json={"name": name, "size": size, "fabric": fabric}
    )


async def _note(
    client: httpx.AsyncClient,
    pattern_id: int,
    body: str,
    *,
    page: int = 2,
    project_id: int | None = None,
) -> httpx.Response:
    payload: dict[str, object] = {"page_number": page, "body": body}
    if project_id is not None:
        payload["project_id"] = project_id
    return await client.post(_notes(pattern_id), json=payload)


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /patterns/{id}/projects (AT-7.1) ---------------------------------------


async def test_create_returns_201_with_location_and_project(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, name="  Linen dress  ", size=" 12 ")

    assert response.status_code == 201
    data = response.json()
    assert set(data) == PROJECT_FIELDS
    assert response.headers["location"] == f"{_projects(pattern_id)}/{data['id']}"
    assert (data["pattern_id"], data["name"], data["size"], data["fabric"]) == (
        pattern_id,
        "Linen dress",
        "12",
        "Washed linen, olive",
    )


async def test_create_with_blank_size_and_fabric_stores_them_as_not_recorded(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await _create(client, pattern_id, size="   ", fabric=None)

    assert response.status_code == 201
    assert (response.json()["size"], response.json()["fabric"]) == (None, None)


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"name": ""}, "name"),
        ({"name": "   "}, "name"),
        ({"name": "x" * 201}, "name"),
        ({}, "name"),
        ({"name": "Dress", "size": "x" * 101}, "size"),
        ({"name": "Dress", "fabric": "x" * 1001}, "fabric"),
    ],
)
async def test_create_refuses_bad_input_with_422(
    client: httpx.AsyncClient, pattern_id: int, payload: dict[str, object], field: str
) -> None:
    response = await client.post(_projects(pattern_id), json=payload)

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

    assert (await _create(client, pattern_id)).status_code == 401


# --- GET /patterns/{id}/projects (AT-7.2, AT-7.3) ---------------------------------


async def test_several_makes_of_one_pattern_are_separate_records(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    first = (await _create(client, pattern_id, name="Summer", size="12", fabric="Linen")).json()
    second = (await _create(client, pattern_id, name="Summer", size="14", fabric="Silk")).json()

    response = await client.get(_projects(pattern_id))

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 25)
    assert [(p["id"], p["size"], p["fabric"]) for p in data["items"]] == [
        (first["id"], "12", "Linen"),
        (second["id"], "14", "Silk"),
    ]


async def test_list_keeps_projects_with_their_own_pattern(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    sweater = (await upload(client, title="Sarah Sweater")).json()["id"]
    await _create(client, pattern_id, name="Dress make")
    await _create(client, sweater, name="Sweater make")

    dress_names = [p["name"] for p in (await client.get(_projects(pattern_id))).json()["items"]]
    sweater_names = [p["name"] for p in (await client.get(_projects(sweater))).json()["items"]]

    assert dress_names == ["Dress make"]
    assert sweater_names == ["Sweater make"]


async def test_list_supports_q_sort_and_paging(client: httpx.AsyncClient, pattern_id: int) -> None:
    await _create(client, pattern_id, name="Bravo", fabric="Cotton lawn")
    await _create(client, pattern_id, name="alpha", fabric="Linen")
    await _create(client, pattern_id, name="Charlie", fabric="Cotton poplin")

    found = await client.get(_projects(pattern_id), params={"q": "COTTON", "sort": "-name"})
    paged = await client.get(_projects(pattern_id), params={"sort": "name", "page_size": 1})

    assert [p["name"] for p in found.json()["items"]] == ["Charlie", "Bravo"]
    assert [p["name"] for p in paged.json()["items"]] == ["alpha"]
    assert paged.json()["total"] == 3


@pytest.mark.parametrize(
    "params",
    [{"sort": "fabric"}, {"page": 0}, {"page_size": 0}, {"page_size": 101}, {"q": "x" * 201}],
)
async def test_list_refuses_bad_parameters_with_422(
    client: httpx.AsyncClient, pattern_id: int, params: dict[str, object]
) -> None:
    response = await client.get(_projects(pattern_id), params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    client.cookies.clear()

    assert (await client.get(_projects(pattern_id))).status_code == 401


async def test_projects_follow_their_pattern_into_recently_deleted_and_back(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    await _create(client, pattern_id, name="Keep me")

    await client.delete(f"/api/v1/patterns/{pattern_id}")
    hidden = await client.get(_projects(pattern_id))
    await client.post(f"/api/v1/patterns/{pattern_id}/restore")
    back = await client.get(_projects(pattern_id))

    assert hidden.status_code == 404
    assert [p["name"] for p in back.json()["items"]] == ["Keep me"]


# --- GET /patterns/{id}/projects/{project_id} (AT-7.3) ----------------------------


async def test_read_returns_the_same_saved_details(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()

    response = await client.get(f"{_projects(pattern_id)}/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


async def test_read_a_missing_project_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await client.get(f"{_projects(pattern_id)}/999")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_read_a_project_through_another_of_her_patterns_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    created = (await _create(client, pattern_id)).json()
    sweater = (await upload(client, title="Sarah Sweater")).json()["id"]

    response = await client.get(f"{_projects(sweater)}/{created['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_read_when_signed_out_returns_401(client: httpx.AsyncClient, pattern_id: int) -> None:
    created = (await _create(client, pattern_id)).json()
    client.cookies.clear()

    assert (await client.get(f"{_projects(pattern_id)}/{created['id']}")).status_code == 401


# --- Pattern notes and project notes (AT-7.4 to AT-7.7) ----------------------------


async def test_a_note_saved_without_a_project_stays_a_pattern_note(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    project = (await _create(client, pattern_id, name="Project One")).json()
    await _note(client, pattern_id, "For every make")

    every_note = (await client.get(_notes(pattern_id))).json()["items"]
    project_notes = (
        await client.get(_notes(pattern_id), params={"project_id": project["id"]})
    ).json()["items"]

    assert [(n["body"], n["project_id"]) for n in every_note] == [("For every make", None)]
    assert project_notes == []


async def test_a_note_saved_for_a_project_belongs_to_that_project_and_page(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    project = (await _create(client, pattern_id, name="Project One")).json()

    response = await _note(client, pattern_id, "Only this make", page=5, project_id=project["id"])

    assert response.status_code == 201
    assert (response.json()["project_id"], response.json()["page_number"]) == (project["id"], 5)


async def test_one_projects_notes_are_not_shown_as_anothers(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    one = (await _create(client, pattern_id, name="Project One")).json()
    two = (await _create(client, pattern_id, name="Project Two")).json()
    await _note(client, pattern_id, "One's note", project_id=one["id"])

    two_notes = await client.get(_notes(pattern_id), params={"project_id": two["id"]})
    one_notes = await client.get(_notes(pattern_id), params={"project_id": one["id"]})

    assert two_notes.json()["items"] == []
    assert [n["body"] for n in one_notes.json()["items"]] == ["One's note"]


async def test_note_scope_is_kept_after_signing_out_and_back_in(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    project = (await _create(client, pattern_id, name="Project One")).json()
    await _note(client, pattern_id, "Pattern note", page=2)
    await _note(client, pattern_id, "Project note", page=2, project_id=project["id"])
    await client.delete("/api/v1/sessions/current")
    await client.post(
        "/api/v1/sessions", json={"identifier": "sarah_sews", "password": "knit2purl2!"}
    )

    page_two = await client.get(_notes(pattern_id), params={"page_number": 2})

    assert [(n["body"], n["project_id"]) for n in page_two.json()["items"]] == [
        ("Pattern note", None),
        ("Project note", project["id"]),
    ]


async def test_a_note_for_a_project_of_another_pattern_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    sweater = (await upload(client, title="Sarah Sweater")).json()["id"]
    sweater_project = (await _create(client, sweater, name="Wool sweater")).json()

    response = await _note(client, pattern_id, "Wrong one", project_id=sweater_project["id"])

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_note_list_for_a_missing_project_returns_404(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await client.get(_notes(pattern_id), params={"project_id": 999})

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_a_note_with_a_bad_project_id_returns_422(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    response = await client.post(
        _notes(pattern_id), json={"page_number": 1, "body": "Hi", "project_id": 0}
    )

    assert response.status_code == 422
    assert "project_id" in response.json()["detail"]


# --- Privacy (AT-7.8) --------------------------------------------------------------


async def test_another_user_cannot_see_projects_or_their_notes_even_by_direct_link(
    client: httpx.AsyncClient, pattern_id: int
) -> None:
    project = (await _create(client, pattern_id, name="Private make")).json()
    note = (await _note(client, pattern_id, "Private note", project_id=project["id"])).json()
    await _switch_to_new_user(client)

    responses = [
        await client.get(_projects(pattern_id)),
        await client.get(f"{_projects(pattern_id)}/{project['id']}"),
        await client.get(_notes(pattern_id), params={"project_id": project["id"]}),
        await client.get(f"{_notes(pattern_id)}/{note['id']}"),
    ]

    assert [r.status_code for r in responses] == [404, 404, 404, 404]
    assert all("Private" not in r.text for r in responses)


async def test_deleting_a_pattern_forever_takes_it_out_of_its_projects_with_their_notes(
    client: httpx.AsyncClient, pattern_id: int, session_factory: sessionmaker[Session]
) -> None:
    """The project stays: it may hold other patterns, and only she can remove it."""
    project = (await _create(client, pattern_id)).json()
    await _note(client, pattern_id, "Project note", project_id=project["id"])
    await client.delete(f"/api/v1/patterns/{pattern_id}")

    response = await client.post(f"/api/v1/patterns/{pattern_id}/delete-forever")

    assert response.status_code == 204
    with session_factory() as db:
        assert [p.name for p in db.scalars(select(Project))] == ["Linen dress"]
        assert db.scalars(select(ProjectPattern)).all() == []
        assert db.scalars(select(Note)).all() == []
