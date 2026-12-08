"""Pattern folders (Sprint 5 feature 1): "Fall Dress" holding its pattern,
instructions and projector file, in the library and in projects."""

from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.pattern_group import PatternGroup
from tests.conftest import sign_up, stored_files, upload
from tests.test_api.test_split_api import sample_pdf

pytestmark = pytest.mark.anyio

GROUPS = "/api/v1/pattern-groups"
PROJECTS = "/api/v1/projects"
GROUP_FIELDS = {"id", "name", "created_at", "file_count", "kinds", "cover_pattern_id"}


@pytest.fixture
async def signed_in(client: httpx.AsyncClient) -> httpx.AsyncClient:
    await sign_up(client)
    return client


async def _file(client: httpx.AsyncClient, title: str, **kwargs: Any) -> dict[str, Any]:
    response = await upload(client, title=title, **kwargs)
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _group(client: httpx.AsyncClient, name: str, *ids: int) -> dict[str, Any]:
    response = await client.post(GROUPS, json={"name": name, "pattern_ids": list(ids)})
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _project(client: httpx.AsyncClient, name: str = "Holiday outfit") -> int:
    response = await client.post(PROJECTS, json={"name": name})
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


async def _project_file_ids(client: httpx.AsyncClient, project_id: int) -> list[int]:
    response = await client.get(f"{PROJECTS}/{project_id}/patterns", params={"page_size": 100})
    assert response.status_code == 200
    return sorted(item["pattern_id"] for item in response.json()["items"])


# --- Uploading into a folder -----------------------------------------------------


async def test_upload_into_a_new_folder_makes_it_with_the_file(
    signed_in: httpx.AsyncClient,
) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")

    assert file["group_name"] == "Fall Dress"
    response = await signed_in.get(f"{GROUPS}/{file['group_id']}")
    assert response.status_code == 200
    data = response.json()
    assert set(data) == GROUP_FIELDS
    assert data["name"] == "Fall Dress"
    assert data["file_count"] == 1
    assert data["kinds"] == ["pattern"]


async def test_upload_into_an_existing_folder_adds_to_it(signed_in: httpx.AsyncClient) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(
        signed_in,
        "Fall Dress - Projector file",
        kind="projector_file",
        group_id=first["group_id"],
    )

    assert second["group_id"] == first["group_id"]
    data = (await signed_in.get(f"{GROUPS}/{first['group_id']}")).json()
    assert data["file_count"] == 2
    assert data["kinds"] == ["pattern", "projector_file"]


async def test_upload_without_a_folder_leaves_the_file_on_its_own(
    signed_in: httpx.AsyncClient,
) -> None:
    file = await _file(signed_in, "Free tote bag")

    assert file["group_id"] is None
    assert file["group_name"] is None


async def test_upload_refuses_a_new_folder_name_she_already_has(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")

    response = await upload(signed_in, title="Another", new_group_name="Fall Dress")

    assert response.status_code == 409
    assert response.json()["code"] == "duplicate_group_name"
    titles = [p["title"] for p in (await signed_in.get("/api/v1/patterns")).json()["items"]]
    assert titles == ["Fall Dress - Pattern"]
    # Refused before anything was written to storage.
    assert len(stored_files(storage_dir)) == 1


async def test_upload_refuses_both_an_existing_and_a_new_folder(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")

    response = await upload(
        signed_in, title="Other", group_id=first["group_id"], new_group_name="Winter Coat"
    )

    assert response.status_code == 422
    assert response.json()["code"] == "group_choice_conflict"


async def test_upload_into_someone_elses_folder_is_not_found(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = await _file(client, "Fall Dress - Pattern", new_group_name="Fall Dress")
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")

    response = await upload(client, title="Mine", group_id=theirs["group_id"])

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_group_not_found"


async def test_a_failed_upload_does_not_leave_a_new_folder_behind(
    signed_in: httpx.AsyncClient, db_session: Session
) -> None:
    await _file(signed_in, "Taken title")

    response = await upload(signed_in, title="Taken title", new_group_name="Fall Dress")

    assert response.status_code == 409
    assert response.json()["code"] == "duplicate_title"
    assert db_session.scalars(select(PatternGroup)).all() == []


async def test_a_file_uploaded_into_a_folder_joins_the_folders_projects(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": first["group_id"]}
    )

    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])

    assert await _project_file_ids(signed_in, project) == [first["id"], second["id"]]


async def test_split_parts_stay_in_the_source_files_folder(signed_in: httpx.AsyncClient) -> None:
    source = await _file(
        signed_in, "Wrap Dress", content=sample_pdf(4), new_group_name="Wrap Dress"
    )

    response = await signed_in.post(
        f"/api/v1/patterns/{source['id']}/split",
        json={
            "mode": "parts",
            "keep_original": True,
            "ranges": [
                {"start": 1, "end": 2, "kind": "pattern"},
                {"start": 3, "end": 4, "kind": "instructions"},
            ],
        },
    )

    assert response.status_code == 201, response.text
    data = (await signed_in.get(f"{GROUPS}/{source['group_id']}")).json()
    assert data["file_count"] == 3


# --- Listing and filtering --------------------------------------------------------


async def test_library_lists_folders_and_files_on_their_own_separately(
    signed_in: httpx.AsyncClient,
) -> None:
    grouped = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    loose = await _file(signed_in, "Free tote bag")

    folders = (await signed_in.get(GROUPS)).json()
    on_their_own = (await signed_in.get("/api/v1/patterns", params={"grouped": False})).json()
    in_folders = (await signed_in.get("/api/v1/patterns", params={"grouped": True})).json()
    in_fall_dress = (
        await signed_in.get("/api/v1/patterns", params={"group_id": grouped["group_id"]})
    ).json()

    assert set(folders) == {"items", "total", "page", "page_size"}
    assert [f["name"] for f in folders["items"]] == ["Fall Dress"]
    assert [p["id"] for p in on_their_own["items"]] == [loose["id"]]
    assert [p["id"] for p in in_folders["items"]] == [grouped["id"]]
    assert [p["id"] for p in in_fall_dress["items"]] == [grouped["id"]]


async def test_folder_search_matches_its_name_or_a_files_title(
    signed_in: httpx.AsyncClient,
) -> None:
    await _file(signed_in, "Bodice pieces", new_group_name="Fall Dress")
    await _file(signed_in, "Sleeve pieces", new_group_name="Winter Coat")

    by_name = (await signed_in.get(GROUPS, params={"q": "fall"})).json()
    by_file = (await signed_in.get(GROUPS, params={"q": "SLEEVE"})).json()
    nothing = (await signed_in.get(GROUPS, params={"q": "skirt"})).json()

    assert [f["name"] for f in by_name["items"]] == ["Fall Dress"]
    assert [f["name"] for f in by_file["items"]] == ["Winter Coat"]
    assert nothing["items"] == []


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name", ["apron", "Bag", "Coat"]),
        ("-name", ["Coat", "Bag", "apron"]),
        ("created_at", ["Coat", "apron", "Bag"]),
        ("-created_at", ["Bag", "apron", "Coat"]),
    ],
)
async def test_folders_sort_by_whitelisted_fields(
    signed_in: httpx.AsyncClient, sort: str, expected: list[str]
) -> None:
    for name in ("Coat", "apron", "Bag"):
        await _file(signed_in, f"{name} file", new_group_name=name)

    response = await signed_in.get(GROUPS, params={"sort": sort})

    assert [f["name"] for f in response.json()["items"]] == expected


async def test_folder_sort_rejects_an_unknown_field(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.get(GROUPS, params={"sort": "file_count"})

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("page", "page_size", "names", "total"),
    [
        (1, 2, ["A", "B"], 3),
        (2, 2, ["C"], 3),
        (3, 2, [], 3),
        (1, 1, ["A"], 3),
        (1, 100, ["A", "B", "C"], 3),
    ],
)
async def test_folder_pages(
    signed_in: httpx.AsyncClient, page: int, page_size: int, names: list[str], total: int
) -> None:
    for name in ("A", "B", "C"):
        await _file(signed_in, f"{name} file", new_group_name=name)

    response = await signed_in.get(GROUPS, params={"page": page, "page_size": page_size})

    data = response.json()
    assert [f["name"] for f in data["items"]] == names
    assert data["total"] == total
    assert (data["page"], data["page_size"]) == (page, page_size)


async def test_folder_page_size_over_the_maximum_is_refused(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.get(GROUPS, params={"page_size": 101})

    assert response.status_code == 422


async def test_someone_elses_folder_is_not_found_and_not_listed(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = await _file(client, "Fall Dress - Pattern", new_group_name="Fall Dress")
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")

    response = await client.get(f"{GROUPS}/{theirs['group_id']}")
    listed = (await client.get(GROUPS)).json()

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_group_not_found"
    assert listed["items"] == []


# --- Grouping files she already has ------------------------------------------------


async def test_group_into_a_new_folder_returns_201_and_location(
    signed_in: httpx.AsyncClient,
) -> None:
    one = await _file(signed_in, "Pattern pieces")
    two = await _file(signed_in, "Instructions", kind="instructions")

    response = await signed_in.post(
        GROUPS, json={"name": "Fall Dress", "pattern_ids": [one["id"], two["id"]]}
    )

    assert response.status_code == 201
    data = response.json()
    assert response.headers["location"] == f"/api/v1/pattern-groups/{data['id']}"
    assert set(data) == GROUP_FIELDS
    assert data["file_count"] == 2
    assert data["kinds"] == ["pattern", "instructions"]


async def test_group_needs_at_least_one_file_and_a_name(signed_in: httpx.AsyncClient) -> None:
    one = await _file(signed_in, "Pattern pieces")

    no_files = await signed_in.post(GROUPS, json={"name": "Fall Dress", "pattern_ids": []})
    blank = await signed_in.post(GROUPS, json={"name": "  ", "pattern_ids": [one["id"]]})

    assert no_files.status_code == 422
    assert blank.status_code == 422


async def test_group_refuses_a_folder_name_she_already_has(signed_in: httpx.AsyncClient) -> None:
    await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    other = await _file(signed_in, "Other")

    response = await signed_in.post(
        GROUPS, json={"name": "Fall Dress", "pattern_ids": [other["id"]]}
    )

    assert response.status_code == 409
    assert response.json()["code"] == "duplicate_group_name"


async def test_group_with_a_file_not_in_her_library_is_not_found(
    signed_in: httpx.AsyncClient,
) -> None:
    response = await signed_in.post(GROUPS, json={"name": "Fall Dress", "pattern_ids": [999]})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_moving_files_into_a_folder_takes_them_out_of_their_old_one(
    signed_in: httpx.AsyncClient, db_session: Session
) -> None:
    fall = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    stray = await _file(signed_in, "Stray instructions", new_group_name="Old name")

    response = await signed_in.post(
        f"{GROUPS}/{fall['group_id']}/files", json={"pattern_ids": [stray["id"]]}
    )

    assert response.status_code == 200
    assert response.json()["file_count"] == 2
    # The old folder had nothing else in it, so it is gone and its name is free.
    assert [g.name for g in db_session.scalars(select(PatternGroup))] == ["Fall Dress"]


async def test_moving_a_file_in_does_not_pull_its_siblings_into_its_old_projects(
    signed_in: httpx.AsyncClient,
) -> None:
    fall = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    loose = await _file(signed_in, "Instructions")
    project = await _project(signed_in)
    await signed_in.post(f"{PROJECTS}/{project}/patterns", json={"pattern_id": loose["id"]})

    await signed_in.post(f"{GROUPS}/{fall['group_id']}/files", json={"pattern_ids": [loose["id"]]})

    assert await _project_file_ids(signed_in, project) == [loose["id"]]


async def test_moving_a_file_into_a_folder_files_it_under_the_folders_projects(
    signed_in: httpx.AsyncClient,
) -> None:
    fall = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    loose = await _file(signed_in, "Instructions")
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": fall["group_id"]}
    )

    await signed_in.post(f"{GROUPS}/{fall['group_id']}/files", json={"pattern_ids": [loose["id"]]})

    assert await _project_file_ids(signed_in, project) == [fall["id"], loose["id"]]


async def test_add_files_to_a_missing_folder_is_not_found(signed_in: httpx.AsyncClient) -> None:
    file = await _file(signed_in, "Pattern pieces")

    response = await signed_in.post(f"{GROUPS}/999/files", json={"pattern_ids": [file["id"]]})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_group_not_found"


# --- Renaming -----------------------------------------------------------------------


async def test_rename_a_folder(signed_in: httpx.AsyncClient) -> None:
    file = await _file(signed_in, "Pattern pieces", new_group_name="Fall Dres")

    response = await signed_in.patch(f"{GROUPS}/{file['group_id']}", json={"name": "Fall Dress"})

    assert response.status_code == 200
    assert response.json()["name"] == "Fall Dress"


async def test_rename_refuses_a_name_she_already_has(signed_in: httpx.AsyncClient) -> None:
    await _file(signed_in, "A file", new_group_name="Fall Dress")
    other = await _file(signed_in, "B file", new_group_name="Winter Coat")

    response = await signed_in.patch(f"{GROUPS}/{other['group_id']}", json={"name": "Fall Dress"})

    assert response.status_code == 409
    assert response.json()["code"] == "duplicate_group_name"


async def test_rename_a_missing_folder_is_not_found(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.patch(f"{GROUPS}/999", json={"name": "Fall Dress"})

    assert response.status_code == 404


# --- Taking files out, ungrouping, deleting ----------------------------------------


async def test_remove_a_file_from_its_folder_keeps_the_file_and_its_projects(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": first["group_id"]}
    )

    response = await signed_in.delete(f"{GROUPS}/{first['group_id']}/files/{second['id']}")

    assert response.status_code == 204
    assert (await signed_in.get(f"/api/v1/patterns/{second['id']}")).json()["group_id"] is None
    assert await _project_file_ids(signed_in, project) == [first["id"], second["id"]]


async def test_removing_the_last_file_removes_the_folder(signed_in: httpx.AsyncClient) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")

    await signed_in.delete(f"{GROUPS}/{file['group_id']}/files/{file['id']}")

    assert (await signed_in.get(f"{GROUPS}/{file['group_id']}")).status_code == 404


async def test_remove_a_file_that_is_not_in_the_folder_is_not_found(
    signed_in: httpx.AsyncClient,
) -> None:
    grouped = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    loose = await _file(signed_in, "Free tote bag")

    response = await signed_in.delete(f"{GROUPS}/{grouped['group_id']}/files/{loose['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_in_group"


async def test_ungroup_leaves_every_file_on_its_own(signed_in: httpx.AsyncClient) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])

    response = await signed_in.post(f"{GROUPS}/{first['group_id']}/ungroup")

    assert response.status_code == 204
    loose = (await signed_in.get("/api/v1/patterns", params={"grouped": False})).json()
    assert sorted(p["id"] for p in loose["items"]) == [first["id"], second["id"]]
    assert (await signed_in.get(GROUPS)).json()["total"] == 0


async def test_ungroup_a_missing_folder_is_not_found(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.post(f"{GROUPS}/999/ungroup")

    assert response.status_code == 404


async def test_delete_moves_every_file_to_recently_deleted_and_hides_the_folder(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])

    response = await signed_in.post(f"{GROUPS}/{first['group_id']}/delete")

    assert response.status_code == 200
    assert response.json() == {
        "group_id": first["group_id"],
        "deleted_titles": ["Fall Dress - Pattern", "Fall Dress - Instructions"],
    }
    assert (await signed_in.get(GROUPS)).json()["total"] == 0
    trashed = (await signed_in.get("/api/v1/patterns", params={"deleted": True})).json()
    assert trashed["total"] == 2


async def test_restoring_a_file_brings_its_folder_back(signed_in: httpx.AsyncClient) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    await signed_in.post(f"{GROUPS}/{file['group_id']}/delete")

    await signed_in.post(f"/api/v1/patterns/{file['id']}/restore")

    data = (await signed_in.get(f"{GROUPS}/{file['group_id']}")).json()
    assert (data["name"], data["file_count"]) == ("Fall Dress", 1)


async def test_a_hidden_folders_name_can_be_used_again(signed_in: httpx.AsyncClient) -> None:
    old = await _file(signed_in, "Old pattern", new_group_name="Fall Dress")
    await signed_in.post(f"{GROUPS}/{old['group_id']}/delete")

    new = await _file(signed_in, "New pattern", new_group_name="Fall Dress")

    # The hidden folder is reused, so restoring the old file puts it beside the new one.
    assert new["group_id"] == old["group_id"]


async def test_renaming_onto_a_hidden_folders_name_takes_in_its_trashed_files(
    signed_in: httpx.AsyncClient,
) -> None:
    old = await _file(signed_in, "Old pattern", new_group_name="Fall Dress")
    await signed_in.post(f"{GROUPS}/{old['group_id']}/delete")
    new = await _file(signed_in, "New pattern", new_group_name="Fall Dres")

    response = await signed_in.patch(f"{GROUPS}/{new['group_id']}", json={"name": "Fall Dress"})
    await signed_in.post(f"/api/v1/patterns/{old['id']}/restore")

    assert response.status_code == 200
    assert (await signed_in.get(f"{GROUPS}/{new['group_id']}")).json()["file_count"] == 2


async def test_delete_a_missing_folder_is_not_found(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.post(f"{GROUPS}/999/delete")

    assert response.status_code == 404


# --- Folders in projects ---------------------------------------------------------------


async def test_adding_a_folder_to_a_project_files_all_its_files(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])
    project = await _project(signed_in)

    response = await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": first["group_id"], "size": "12"}
    )

    assert response.status_code == 201
    assert response.headers["location"] == f"/api/v1/projects/{project}/patterns"
    items = response.json()
    assert sorted(i["pattern_id"] for i in items) == [first["id"], second["id"]]
    assert {i["pattern_group_name"] for i in items} == {"Fall Dress"}
    assert {i["size"] for i in items} == {"12"}


async def test_adding_a_folder_files_only_what_is_missing(signed_in: httpx.AsyncClient) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])
    project = await _project(signed_in)
    await signed_in.post(f"{PROJECTS}/{project}/patterns", json={"pattern_id": first["id"]})

    response = await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": first["group_id"]}
    )

    assert [i["pattern_id"] for i in response.json()] == [second["id"]]


async def test_adding_a_folder_already_wholly_in_the_project_is_refused(
    signed_in: httpx.AsyncClient,
) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": file["group_id"]}
    )

    response = await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": file["group_id"]}
    )

    assert response.status_code == 409
    assert response.json()["code"] == "group_already_in_project"


async def test_adding_a_folder_to_a_missing_project_is_not_found(
    signed_in: httpx.AsyncClient,
) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")

    response = await signed_in.post(
        f"{PROJECTS}/999/pattern-groups", json={"group_id": file["group_id"]}
    )

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


async def test_project_files_carry_their_folder(signed_in: httpx.AsyncClient) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": file["group_id"]}
    )

    items = (await signed_in.get(f"{PROJECTS}/{project}/patterns")).json()["items"]

    assert [(i["pattern_group_id"], i["pattern_group_name"]) for i in items] == [
        (file["group_id"], "Fall Dress")
    ]


async def test_taking_a_folder_out_of_a_project_unfiles_its_files(
    signed_in: httpx.AsyncClient,
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])
    loose = await _file(signed_in, "Free tote bag")
    project = await _project(signed_in)
    await signed_in.post(
        f"{PROJECTS}/{project}/pattern-groups", json={"group_id": first["group_id"]}
    )
    await signed_in.post(f"{PROJECTS}/{project}/patterns", json={"pattern_id": loose["id"]})

    response = await signed_in.delete(f"{PROJECTS}/{project}/pattern-groups/{first['group_id']}")

    assert response.status_code == 204
    assert await _project_file_ids(signed_in, project) == [loose["id"]]
    assert (await signed_in.get(f"{GROUPS}/{first['group_id']}")).json()["file_count"] == 2


async def test_taking_out_a_folder_that_is_not_in_the_project_is_not_found(
    signed_in: httpx.AsyncClient,
) -> None:
    file = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    project = await _project(signed_in)

    response = await signed_in.delete(f"{PROJECTS}/{project}/pattern-groups/{file['group_id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "group_not_in_project"


# --- Derived values ------------------------------------------------------------------


async def test_file_count_is_worked_out_not_stored(
    signed_in: httpx.AsyncClient, db_session: Session
) -> None:
    first = await _file(signed_in, "Fall Dress - Pattern", new_group_name="Fall Dress")
    second = await _file(signed_in, "Fall Dress - Instructions", group_id=first["group_id"])
    columns = set(PatternGroup.__table__.columns.keys())

    await signed_in.delete(f"/api/v1/patterns/{second['id']}")
    data = (await signed_in.get(f"{GROUPS}/{first['group_id']}")).json()

    assert columns == {"id", "owner_id", "name", "created_at"}
    assert data["file_count"] == 1


async def test_cover_is_the_folders_pattern_file_even_when_uploaded_later(
    signed_in: httpx.AsyncClient,
) -> None:
    instructions = await _file(
        signed_in, "Fall Dress - Instructions", kind="instructions", new_group_name="Fall Dress"
    )
    pattern = await _file(
        signed_in, "Fall Dress - Pattern", kind="pattern", group_id=instructions["group_id"]
    )

    data = (await signed_in.get(f"{GROUPS}/{instructions['group_id']}")).json()

    assert data["cover_pattern_id"] == pattern["id"]


async def test_cover_falls_back_to_the_first_file_and_is_worked_out_not_stored(
    signed_in: httpx.AsyncClient,
) -> None:
    instructions = await _file(
        signed_in, "Fall Dress - Instructions", kind="instructions", new_group_name="Fall Dress"
    )
    projector = await _file(
        signed_in,
        "Fall Dress - Projector file",
        kind="projector_file",
        group_id=instructions["group_id"],
    )
    pattern = await _file(
        signed_in, "Fall Dress - Pattern", kind="pattern", group_id=instructions["group_id"]
    )
    columns = set(PatternGroup.__table__.columns.keys())

    await signed_in.delete(f"/api/v1/patterns/{pattern['id']}")
    listed = (await signed_in.get(GROUPS)).json()["items"]

    assert "cover_pattern_id" not in columns
    assert [item["cover_pattern_id"] for item in listed] == [instructions["id"]]
    # The projector file is newer, so the older instructions file wins.
    assert projector["id"] > instructions["id"]
