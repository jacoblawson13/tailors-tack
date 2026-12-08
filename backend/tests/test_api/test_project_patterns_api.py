"""Projects of her own, with patterns filed under them (backlog item 7, as changed
by the team on 2026-10-28), through the API.
"""

import httpx
import pytest

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

PROJECTS = "/api/v1/projects"
PROJECT_FIELDS = {
    "id",
    "name",
    "pattern_count",
    "steps_done",
    "steps_total",
    "available_offline",
    "created_at",
    "deleted_at",
    "purge_at",
    "is_complete",
    "completed_on",
    "sale_price_cents",
}
FILED_FIELDS = {
    "project_id",
    "pattern_id",
    "pattern_title",
    "pattern_kind",
    "pattern_kind_name",
    "pattern_group_id",
    "pattern_group_name",
    "size",
    "material_notes",
    "materials",
    "created_at",
}


@pytest.fixture
async def dress_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


async def _project(
    client: httpx.AsyncClient, name: str = "Summer outfit", fabric: str | None = None
) -> dict[str, object]:
    # `fabric` is accepted by this test helper only to exercise old call sites;
    # the current API has project-specific materials rather than project Fabric.
    response = await client.post(PROJECTS, json={"name": name})
    assert response.status_code == 201
    data: dict[str, object] = response.json()
    return data


def _patterns(project_id: object) -> str:
    return f"{PROJECTS}/{project_id}/patterns"


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /projects ---------------------------------------------------------------


async def test_create_returns_201_with_location_and_project(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.post(PROJECTS, json={"name": "  Summer outfit "})

    assert response.status_code == 201
    data = response.json()
    assert set(data) == PROJECT_FIELDS
    assert data["name"] == "Summer outfit"
    assert response.headers["location"] == f"{PROJECTS}/{data['id']}"


@pytest.mark.parametrize(
    "payload",
    [{}, {"name": "   "}, {"name": "x" * 201}, {"name": "ok", "fabric": "x" * 1001}],
)
async def test_create_refuses_bad_input_with_422(
    client: httpx.AsyncClient, dress_id: int, payload: dict[str, str]
) -> None:
    response = await client.post(PROJECTS, json=payload)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_create_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.post(PROJECTS, json={"name": "Outfit"})

    assert response.status_code == 401


# --- GET /projects and /projects/{id} -----------------------------------------------


async def test_list_returns_her_projects_in_the_standard_envelope(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    await _project(client, name="Linen dress")
    await _project(client, name="Wool coat")

    response = await client.get(PROJECTS, params={"q": "wool", "sort": "-name"})

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [p["name"] for p in data["items"]] == ["Wool coat"]
    assert (data["total"], data["page"], data["page_size"]) == (1, 1, 25)


@pytest.mark.parametrize(
    "params", [{"sort": "fabric"}, {"page": 0}, {"page_size": 101}, {"page_size": 0}]
)
async def test_list_refuses_bad_parameters_with_422(
    client: httpx.AsyncClient, dress_id: int, params: dict[str, object]
) -> None:
    response = await client.get(PROJECTS, params=params)

    assert response.status_code == 422


async def test_read_returns_the_project(client: httpx.AsyncClient, dress_id: int) -> None:
    project = await _project(client)

    response = await client.get(f"{PROJECTS}/{project['id']}")

    assert response.status_code == 200
    assert response.json() == project


async def test_read_a_missing_project_returns_404(client: httpx.AsyncClient, dress_id: int) -> None:
    response = await client.get(f"{PROJECTS}/999")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


# --- POST /projects/{id}/patterns -----------------------------------------------------


async def test_filing_a_pattern_returns_201_with_location(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)

    response = await client.post(
        _patterns(project["id"]), json={"pattern_id": dress_id, "size": " 12 "}
    )

    assert response.status_code == 201
    data = response.json()
    assert set(data) == FILED_FIELDS
    assert (data["project_id"], data["pattern_id"], data["pattern_title"], data["size"]) == (
        project["id"],
        dress_id,
        "Chloe Dress",
        "12",
    )
    assert response.headers["location"] == f"{_patterns(project['id'])}/{dress_id}"
    assert (await client.get(response.headers["location"])).json() == data


async def test_a_projects_pattern_and_its_instructions_each_say_what_they_are(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    # Product owner, 2026-10-29: instructions usually come as their own PDF.
    steps_id = (
        await upload(client, title="Chloe instructions", filename="steps.pdf", kind="instructions")
    ).json()["id"]
    chart_id = (
        await upload(
            client,
            title="Chloe yardage",
            filename="chart.pdf",
            kind="other",
            kind_name="Fabric chart",
        )
    ).json()["id"]
    project = await _project(client, name="Chloe for Fall")
    for pattern_id in (dress_id, steps_id, chart_id):
        await client.post(_patterns(project["id"]), json={"pattern_id": pattern_id})

    listed = (await client.get(_patterns(project["id"]), params={"sort": "title"})).json()

    assert [
        (f["pattern_title"], f["pattern_kind"], f["pattern_kind_name"]) for f in listed["items"]
    ] == [
        ("Chloe Dress", "pattern", None),
        ("Chloe instructions", "instructions", None),
        ("Chloe yardage", "other", "Fabric chart"),
    ]


async def test_one_project_holds_several_patterns_and_each_shows_on_its_pattern_page(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    skirt_id = (await upload(client, title="Gathered Skirt", filename="skirt.pdf")).json()["id"]
    project = await _project(client, name="Summer outfit")
    await client.post(_patterns(project["id"]), json={"pattern_id": dress_id, "size": "12"})
    await client.post(_patterns(project["id"]), json={"pattern_id": skirt_id, "size": "14"})

    listed = (await client.get(_patterns(project["id"]), params={"sort": "title"})).json()
    on_skirt_page = (await client.get(f"/api/v1/patterns/{skirt_id}/projects")).json()

    assert [(f["pattern_title"], f["size"]) for f in listed["items"]] == [
        ("Chloe Dress", "12"),
        ("Gathered Skirt", "14"),
    ]
    assert [(p["id"], p["name"], p["size"]) for p in on_skirt_page["items"]] == [
        (project["id"], "Summer outfit", "14")
    ]


async def test_filing_the_same_pattern_twice_returns_409(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)
    await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})

    response = await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})

    assert response.status_code == 409
    assert response.json()["code"] == "pattern_already_in_project"


@pytest.mark.parametrize("payload", [{}, {"pattern_id": 0}, {"pattern_id": 1, "size": "x" * 101}])
async def test_filing_with_bad_input_returns_422(
    client: httpx.AsyncClient, dress_id: int, payload: dict[str, object]
) -> None:
    project = await _project(client)

    response = await client.post(_patterns(project["id"]), json=payload)

    assert response.status_code == 422


async def test_filing_a_missing_pattern_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)

    response = await client.post(_patterns(project["id"]), json={"pattern_id": 999})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_reading_a_pattern_not_in_the_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)

    response = await client.get(f"{_patterns(project['id'])}/{dress_id}")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_in_project"


# --- DELETE /projects/{id}/patterns/{pattern_id} ----------------------------------------


async def test_unfiling_returns_204_and_keeps_the_pattern(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)
    await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})

    response = await client.delete(f"{_patterns(project['id'])}/{dress_id}")

    assert response.status_code == 204
    assert (await client.get(_patterns(project["id"]))).json()["total"] == 0
    assert (await client.get(f"/api/v1/patterns/{dress_id}")).status_code == 200


async def test_unfiling_a_pattern_not_in_the_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)

    response = await client.delete(f"{_patterns(project['id'])}/{dress_id}")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_in_project"


async def test_a_project_note_remains_visible_when_unfiled_and_refiled(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client)
    filed = await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})
    assert filed.status_code == 201
    notes = f"/api/v1/patterns/{dress_id}/notes"
    created = await client.post(
        notes, json={"page_number": 1, "body": "Project note", "project_id": project["id"]}
    )
    assert created.status_code == 201
    original = created.json()
    assert original["origin_project_name"] == "Summer outfit"

    unfiled = await client.delete(f"{_patterns(project['id'])}/{dress_id}")
    assert unfiled.status_code == 204
    while_out = (await client.get(notes)).json()
    assert while_out["total"] == 1
    assert [
        (n["id"], n["body"], n["project_id"], n["origin_project_name"]) for n in while_out["items"]
    ] == [(original["id"], "Project note", project["id"], "Summer outfit")]

    refiled = await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})
    assert refiled.status_code == 201
    back_in = (await client.get(notes)).json()
    assert back_in["total"] == 1
    assert [
        (n["id"], n["body"], n["project_id"], n["origin_project_name"]) for n in back_in["items"]
    ] == [(original["id"], "Project note", project["id"], "Summer outfit")]


# --- Privacy (AT-7.8) -----------------------------------------------------------------


async def test_another_user_cannot_see_or_use_her_projects(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client, name="Private outfit")
    await client.post(_patterns(project["id"]), json={"pattern_id": dress_id})
    await _switch_to_new_user(client)
    their_pattern = (await upload(client, title="Theirs")).json()["id"]

    responses = [
        await client.get(f"{PROJECTS}/{project['id']}"),
        await client.get(_patterns(project["id"])),
        await client.get(f"{_patterns(project['id'])}/{dress_id}"),
        await client.post(_patterns(project["id"]), json={"pattern_id": their_pattern}),
        await client.delete(f"{_patterns(project['id'])}/{dress_id}"),
    ]
    their_list = (await client.get(PROJECTS)).json()

    assert [r.status_code for r in responses] == [404, 404, 404, 404, 404]
    assert all("Private outfit" not in r.text for r in responses)
    assert their_list["total"] == 0
