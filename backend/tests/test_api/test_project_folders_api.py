"""Projects as folders (SCRUM-26, 2026-10-28): folders inside folders, renaming,
moving folders and patterns, and the counts a folder tile shows, through the API.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import event
from sqlalchemy.engine import Engine

from tests.conftest import sign_up, upload

pytestmark = pytest.mark.anyio

PROJECTS = "/api/v1/projects"


@pytest.fixture
async def dress_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await upload(client, title="Chloe Dress")
    return int(response.json()["id"])


async def _project(
    client: httpx.AsyncClient, name: str, parent_id: object = None, fabric: str | None = None
) -> dict[str, Any]:
    response = await client.post(PROJECTS, json={"name": name, "parent_id": parent_id})
    assert response.status_code == 201
    data: dict[str, Any] = response.json()
    return data


async def _file(
    client: httpx.AsyncClient, project_id: object, pattern_id: int, size: str | None = None
) -> None:
    response = await client.post(
        f"{PROJECTS}/{project_id}/patterns", json={"pattern_id": pattern_id, "size": size}
    )
    assert response.status_code == 201


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- Folders inside folders -----------------------------------------------------


async def test_create_inside_a_folder_returns_201_with_its_parent(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(PROJECTS, json={"name": "Dresses", "parent_id": sewing["id"]})

    assert response.status_code == 201
    assert response.json()["parent_id"] == sewing["id"]


async def test_create_inside_a_missing_folder_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.post(PROJECTS, json={"name": "Dresses", "parent_id": 999})

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_create_inside_another_users_folder_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    hers = await _project(client, "Sewing")
    await _switch_to_new_user(client)

    response = await client.post(PROJECTS, json={"name": "Mine", "parent_id": hers["id"]})

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_top_level_lists_only_projects_in_no_folder(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    await _project(client, "Dresses", sewing["id"])

    everything = (await client.get(PROJECTS)).json()
    top = (await client.get(PROJECTS, params={"top_level": "true"})).json()

    assert [p["name"] for p in everything["items"]] == ["Sewing", "Dresses"]
    assert [p["name"] for p in top["items"]] == ["Sewing"]
    assert top["total"] == 1


async def test_list_folders_returns_those_directly_inside_by_name(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    tops = await _project(client, "Tops", sewing["id"])
    await _project(client, "Dresses", sewing["id"])
    await _project(client, "Blouses", tops["id"])

    response = await client.get(f"{PROJECTS}/{sewing['id']}/projects")

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [p["name"] for p in data["items"]] == ["Dresses", "Tops"]
    assert data["total"] == 2


async def test_list_folders_of_a_missing_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.get(f"{PROJECTS}/999/projects")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_read_gives_the_breadcrumb_outermost_first(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    linen = await _project(client, "Linen dress", dresses["id"])

    response = await client.get(f"{PROJECTS}/{linen['id']}")

    assert response.status_code == 200
    assert response.json()["path"] == [
        {"id": sewing["id"], "name": "Sewing"},
        {"id": dresses["id"], "name": "Dresses"},
    ]


# --- Counts on a folder tile (derived, never stored) ----------------------------


async def test_counts_are_patterns_and_folders_directly_inside(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    skirt_id = int((await upload(client, title="A-line Skirt")).json()["id"])
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    await _file(client, sewing["id"], dress_id)
    await _file(client, sewing["id"], skirt_id)
    await _file(client, dresses["id"], dress_id)

    data = (await client.get(f"{PROJECTS}/{sewing['id']}")).json()

    assert (data["pattern_count"], data["folder_count"]) == (2, 1)


async def test_pattern_count_is_worked_out_on_read_not_stored(
    client: httpx.AsyncClient, dress_id: int, engine: Engine
) -> None:
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)
    assert (await client.delete(f"/api/v1/patterns/{dress_id}")).status_code == 204

    writes: list[str] = []

    def record(conn: object, cursor: object, statement: str, *args: object) -> None:
        if not statement.lstrip().upper().startswith("SELECT"):
            writes.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        data = (await client.get(f"{PROJECTS}/{sewing['id']}")).json()
    finally:
        event.remove(engine, "before_cursor_execute", record)

    # The pattern is in Recently Deleted, so it no longer counts, and reading wrote nothing.
    assert data["pattern_count"] == 0
    assert [w for w in writes if "projects" in w] == []


# --- PATCH /projects/{id} ---------------------------------------------------------


async def test_rename_changes_the_name_and_keeps_the_fabric(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client, "Sewing", fabric="Linen")

    response = await client.patch(f"{PROJECTS}/{project['id']}", json={"name": "  Summer  "})

    assert response.status_code == 200
    assert response.json()["name"] == "Summer"
    assert (await client.get(f"{PROJECTS}/{project['id']}")).json()["name"] == "Summer"


async def test_update_refuses_the_removed_project_wide_fabric_field(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    project = await _project(client, "Sewing")

    response = await client.patch(f"{PROJECTS}/{project['id']}", json={"fabric": "Linen"})

    assert response.status_code == 422
    assert "fabric" in response.json()["detail"]


@pytest.mark.parametrize("payload", [{"name": "   "}, {"name": "x" * 201}, {"fabric": "x" * 1001}])
async def test_update_refuses_bad_input_with_422(
    client: httpx.AsyncClient, dress_id: int, payload: dict[str, str]
) -> None:
    project = await _project(client, "Sewing")

    response = await client.patch(f"{PROJECTS}/{project['id']}", json=payload)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_update_a_missing_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.patch(f"{PROJECTS}/999", json={"name": "Summer"})

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


# --- POST /projects/{id}/move -----------------------------------------------------


async def test_move_puts_a_folder_inside_another(client: httpx.AsyncClient, dress_id: int) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses")

    response = await client.post(
        f"{PROJECTS}/{dresses['id']}/move", json={"parent_id": sewing["id"]}
    )

    assert response.status_code == 200
    assert response.json()["parent_id"] == sewing["id"]
    assert response.json()["path"] == [{"id": sewing["id"], "name": "Sewing"}]


async def test_move_to_null_returns_a_folder_to_the_top_level(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])

    response = await client.post(f"{PROJECTS}/{dresses['id']}/move", json={"parent_id": None})

    assert response.status_code == 200
    assert response.json()["parent_id"] is None


async def test_move_into_itself_returns_409(client: httpx.AsyncClient, dress_id: int) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(
        f"{PROJECTS}/{sewing['id']}/move", json={"parent_id": sewing["id"]}
    )

    assert response.status_code == 409
    assert response.json()["code"] == "project_move_cycle"


async def test_move_into_a_folder_within_it_returns_409(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    linen = await _project(client, "Linen dress", dresses["id"])

    response = await client.post(f"{PROJECTS}/{sewing['id']}/move", json={"parent_id": linen["id"]})

    assert response.status_code == 409
    assert response.json()["code"] == "project_move_cycle"
    assert (await client.get(f"{PROJECTS}/{sewing['id']}")).json()["parent_id"] is None


async def test_move_into_a_missing_folder_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(f"{PROJECTS}/{sewing['id']}/move", json={"parent_id": 999})

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_move_with_a_bad_parent_returns_422(client: httpx.AsyncClient, dress_id: int) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(f"{PROJECTS}/{sewing['id']}/move", json={"parent_id": 0})

    assert response.status_code == 422


# --- POST /projects/{id}/patterns/{pattern_id}/move -------------------------------


async def test_move_pattern_files_it_in_the_other_project_at_the_same_size(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    summer = await _project(client, "Summer")
    winter = await _project(client, "Winter")
    await _file(client, summer["id"], dress_id, size="12")

    response = await client.post(
        f"{PROJECTS}/{summer['id']}/patterns/{dress_id}/move", json={"project_id": winter["id"]}
    )

    assert response.status_code == 200
    data = response.json()
    assert (data["project_id"], data["pattern_id"], data["size"]) == (winter["id"], dress_id, "12")
    assert (await client.get(f"{PROJECTS}/{summer['id']}/patterns")).json()["total"] == 0
    assert (await client.get(f"/api/v1/patterns/{dress_id}")).status_code == 200


async def test_move_pattern_already_in_the_other_project_returns_409(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    summer = await _project(client, "Summer")
    winter = await _project(client, "Winter")
    await _file(client, summer["id"], dress_id)
    await _file(client, winter["id"], dress_id)

    response = await client.post(
        f"{PROJECTS}/{summer['id']}/patterns/{dress_id}/move", json={"project_id": winter["id"]}
    )

    assert response.status_code == 409
    assert response.json()["code"] == "pattern_already_in_project"
    assert (await client.get(f"{PROJECTS}/{summer['id']}/patterns")).json()["total"] == 1


async def test_move_pattern_not_in_the_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    summer = await _project(client, "Summer")
    winter = await _project(client, "Winter")

    response = await client.post(
        f"{PROJECTS}/{summer['id']}/patterns/{dress_id}/move", json={"project_id": winter["id"]}
    )

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_in_project"


async def test_move_pattern_to_a_missing_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    summer = await _project(client, "Summer")
    await _file(client, summer["id"], dress_id)

    response = await client.post(
        f"{PROJECTS}/{summer['id']}/patterns/{dress_id}/move", json={"project_id": 999}
    )

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_move_pattern_with_no_target_returns_422(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    summer = await _project(client, "Summer")
    await _file(client, summer["id"], dress_id)

    response = await client.post(f"{PROJECTS}/{summer['id']}/patterns/{dress_id}/move", json={})

    assert response.status_code == 422


# --- POST /projects/{id}/delete and /restore ---------------------------------------


async def test_delete_moves_the_folders_to_recently_deleted_and_keeps_every_pattern(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    """Backlog item 11 (AT-11.1, AT-11.2, AT-11.3)."""
    skirt_id = int((await upload(client, title="A-line Skirt")).json()["id"])
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    elsewhere = await _project(client, "Elsewhere")
    await _file(client, dresses["id"], dress_id)
    await _file(client, sewing["id"], skirt_id)
    await _file(client, elsewhere["id"], skirt_id)

    response = await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    assert response.status_code == 200
    assert response.json() == {
        "project_id": sewing["id"],
        "folder_count": 1,
        "kept_patterns": ["Chloe Dress", "A-line Skirt"],
    }
    assert (await client.get(f"{PROJECTS}/{sewing['id']}")).status_code == 404
    assert (await client.get(f"{PROJECTS}/{dresses['id']}")).status_code == 404
    assert [p["name"] for p in (await client.get(PROJECTS)).json()["items"]] == ["Elsewhere"]
    # Both PDFs are still in her library, readable, and not in Recently Deleted.
    assert (await client.get(f"/api/v1/patterns/{dress_id}")).status_code == 200
    assert (await client.get(f"/api/v1/patterns/{dress_id}/file")).status_code == 200
    library = (await client.get("/api/v1/patterns")).json()
    assert sorted(p["title"] for p in library["items"]) == ["A-line Skirt", "Chloe Dress"]
    deleted = (await client.get("/api/v1/patterns", params={"deleted": "true"})).json()
    assert deleted["total"] == 0
    # The dress is now in no project, as after upload; the skirt is still in Elsewhere.
    assert (await client.get(f"/api/v1/patterns/{dress_id}/projects")).json()["total"] == 0
    assert (await client.get(f"{PROJECTS}/{elsewhere['id']}/patterns")).json()["total"] == 1


async def test_delete_an_empty_folder_lists_no_patterns(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    assert response.status_code == 200
    assert response.json() == {"project_id": sewing["id"], "folder_count": 0, "kept_patterns": []}


async def test_delete_keeps_a_patterns_notes_and_clips(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    """AT-11.4: what she made on the PDF is not touched."""
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)
    clip = await client.post(
        f"/api/v1/patterns/{dress_id}/clips",
        json={"page_number": 1, "x": 0.1, "y": 0.1, "width": 0.2, "height": 0.2, "title": "Collar"},
    )
    assert clip.status_code == 201

    await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    clips = (await client.get(f"/api/v1/patterns/{dress_id}/clips")).json()
    assert [c["title"] for c in clips["items"]] == ["Collar"]


async def test_restoring_a_deleted_folder_puts_its_patterns_back_in_it(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    """AT-11.5."""
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)
    await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    await client.post(f"{PROJECTS}/{sewing['id']}/restore")

    filed = (await client.get(f"{PROJECTS}/{sewing['id']}/patterns")).json()
    assert [p["pattern_id"] for p in filed["items"]] == [dress_id]


async def test_delete_a_missing_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.post(f"{PROJECTS}/999/delete")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_a_deleted_project_leaves_its_pdf_notes_visible_with_their_origin(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    elsewhere = await _project(client, "Elsewhere")
    await _file(client, sewing["id"], dress_id)
    await _file(client, elsewhere["id"], dress_id)
    notes = f"/api/v1/patterns/{dress_id}/notes"
    created = await client.post(
        notes, json={"page_number": 1, "body": "Sewing only", "project_id": sewing["id"]}
    )
    assert created.status_code == 201
    original = created.json()
    assert original["origin_project_name"] == "Sewing"

    deleted = await client.post(f"{PROJECTS}/{sewing['id']}/delete")
    assert deleted.status_code == 200

    filed = (await client.get(f"/api/v1/patterns/{dress_id}/projects")).json()
    assert [p["name"] for p in filed["items"]] == ["Elsewhere"]
    while_deleted = (await client.get(notes)).json()
    assert while_deleted["total"] == 1
    assert [(n["id"], n["body"], n["origin_project_name"]) for n in while_deleted["items"]] == [
        (original["id"], "Sewing only", "Sewing")
    ]

    restored = await client.post(f"{PROJECTS}/{sewing['id']}/restore")
    assert restored.status_code == 200
    after_restore = (await client.get(notes)).json()
    assert after_restore["total"] == 1
    assert [(n["id"], n["body"], n["origin_project_name"]) for n in after_restore["items"]] == [
        (original["id"], "Sewing only", "Sewing")
    ]


async def test_recently_deleted_lists_each_deleted_folder_but_not_those_inside(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    await _project(client, "Dresses", sewing["id"])
    await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    response = await client.get(PROJECTS, params={"deleted": "true"})

    data = response.json()
    assert [p["name"] for p in data["items"]] == ["Sewing"]
    item = data["items"][0]
    assert item["deleted_at"] is not None
    assert item["purge_at"] > item["deleted_at"]


async def test_restore_brings_back_the_folder_with_the_folders_deleted_with_it(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    response = await client.post(f"{PROJECTS}/{sewing['id']}/restore")

    assert response.status_code == 200
    assert (response.json()["deleted_at"], response.json()["folder_count"]) == (None, 1)
    assert (await client.get(f"{PROJECTS}/{dresses['id']}")).status_code == 200
    assert (await client.get(PROJECTS, params={"deleted": "true"})).json()["total"] == 0


async def test_restore_puts_a_folder_whose_parent_is_still_deleted_at_the_top(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    dresses = await _project(client, "Dresses", sewing["id"])
    await client.post(f"{PROJECTS}/{dresses['id']}/delete")
    await client.post(f"{PROJECTS}/{sewing['id']}/delete")

    response = await client.post(f"{PROJECTS}/{dresses['id']}/restore")

    assert response.status_code == 200
    assert (response.json()["parent_id"], response.json()["path"]) == (None, [])


async def test_restore_a_project_not_in_recently_deleted_returns_409(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.post(f"{PROJECTS}/{sewing['id']}/restore")

    assert response.status_code == 409
    assert response.json()["code"] == "project_not_deleted"


async def test_restore_a_missing_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    response = await client.post(f"{PROJECTS}/999/restore")

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_another_user_cannot_delete_or_restore_her_project(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    await _switch_to_new_user(client)

    assert (await client.post(f"{PROJECTS}/{sewing['id']}/delete")).status_code == 404
    assert (await client.post(f"{PROJECTS}/{sewing['id']}/restore")).status_code == 404


# --- Changing a pattern's size in a project (product owner feedback, 2026-10-29) -


async def test_update_size_adds_a_size_she_did_not_record(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)

    response = await client.patch(
        f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json={"size": "  12, graded to 14  "}
    )

    assert response.status_code == 200
    assert response.json()["size"] == "12, graded to 14"
    assert response.json()["pattern_id"] == dress_id
    reread = await client.get(f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}")
    assert reread.json()["size"] == "12, graded to 14"


@pytest.mark.parametrize("size", [None, "", "   "])
async def test_update_size_can_clear_it(
    client: httpx.AsyncClient, dress_id: int, size: str | None
) -> None:
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id, size="12")

    response = await client.patch(
        f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json={"size": size}
    )

    assert response.status_code == 200
    assert response.json()["size"] is None


async def test_update_size_changes_only_this_project(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    coats = await _project(client, "Coats")
    await _file(client, sewing["id"], dress_id, size="12")
    await _file(client, coats["id"], dress_id, size="10")

    await client.patch(f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json={"size": "14"})

    other = await client.get(f"{PROJECTS}/{coats['id']}/patterns/{dress_id}")
    assert other.json()["size"] == "10"


@pytest.mark.parametrize("body", [{}, {"size": "x" * 101}])
async def test_update_size_with_no_or_a_long_size_returns_422(
    client: httpx.AsyncClient, dress_id: int, body: dict[str, str]
) -> None:
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)

    response = await client.patch(f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json=body)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_update_size_of_a_pattern_not_in_the_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")

    response = await client.patch(
        f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json={"size": "12"}
    )

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_in_project"


async def test_update_size_in_another_users_project_returns_404(
    client: httpx.AsyncClient, dress_id: int
) -> None:
    sewing = await _project(client, "Sewing")
    await _file(client, sewing["id"], dress_id)
    await _switch_to_new_user(client)

    response = await client.patch(
        f"{PROJECTS}/{sewing['id']}/patterns/{dress_id}", json={"size": "12"}
    )

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"
