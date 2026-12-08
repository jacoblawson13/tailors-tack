"""Sprint 5 feature 2: sale price, completion date, Mark complete / in progress,
the Completed / In progress filter, and photos of the finished make."""

import io
from datetime import date
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.models.project import MAX_PHOTOS_PER_PROJECT, MAX_SALE_PRICE_CENTS, Project
from tests.conftest import HEIC_PHOTO, MINIMAL_PDF, photo, sign_up, stored_files

pytestmark = pytest.mark.anyio

PROJECTS = "/api/v1/projects"
PHOTO_FIELDS = {"id", "project_id", "width", "height", "created_at", "image_url"}


@pytest.fixture
async def project_id(client: httpx.AsyncClient) -> int:
    await sign_up(client)
    response = await client.post(PROJECTS, json={"name": "Fall dress"})
    return int(response.json()["id"])


async def _new(client: httpx.AsyncClient, name: str) -> int:
    return int((await client.post(PROJECTS, json={"name": name})).json()["id"])


async def _complete(client: httpx.AsyncClient, project_id: int, **body: object) -> httpx.Response:
    return await client.post(
        f"{PROJECTS}/{project_id}/complete", json={"completed_on": "2026-12-05", **body}
    )


async def _add_photo(
    client: httpx.AsyncClient,
    project_id: int,
    content: bytes | None = None,
    filename: str = "dress.png",
) -> httpx.Response:
    return await client.post(
        f"{PROJECTS}/{project_id}/photos",
        files={"file": (filename, photo() if content is None else content, "image/png")},
    )


# --- A new project ------------------------------------------------------------------


async def test_a_new_project_is_in_progress_with_no_price(
    client: httpx.AsyncClient, project_id: int
) -> None:
    data = (await client.get(f"{PROJECTS}/{project_id}")).json()

    assert (data["is_complete"], data["completed_on"], data["sale_price_cents"]) == (
        False,
        None,
        None,
    )


# --- Mark complete (a state transition) -----------------------------------------------


async def test_mark_complete_records_the_day_and_price(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await _complete(client, project_id, sale_price_cents=8500)

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == project_id
    assert data["is_complete"] is True
    assert data["completed_on"] == "2026-12-05"
    assert data["sale_price_cents"] == 8500


async def test_mark_complete_without_a_price_keeps_the_one_already_entered(
    client: httpx.AsyncClient, project_id: int
) -> None:
    await client.patch(f"{PROJECTS}/{project_id}", json={"sale_price_cents": 12000})

    data = (await _complete(client, project_id)).json()

    assert data["sale_price_cents"] == 12000


async def test_mark_complete_with_a_null_price_clears_it(
    client: httpx.AsyncClient, project_id: int
) -> None:
    await client.patch(f"{PROJECTS}/{project_id}", json={"sale_price_cents": 12000})

    data = (await _complete(client, project_id, sale_price_cents=None)).json()

    assert data["is_complete"] is True
    assert data["sale_price_cents"] is None


async def test_mark_complete_twice_is_refused(client: httpx.AsyncClient, project_id: int) -> None:
    await _complete(client, project_id)

    response = await _complete(client, project_id)

    assert response.status_code == 409
    assert response.json()["code"] == "project_already_complete"


async def test_mark_complete_needs_a_date(client: httpx.AsyncClient, project_id: int) -> None:
    response = await client.post(f"{PROJECTS}/{project_id}/complete", json={})

    assert response.status_code == 422


async def test_mark_complete_on_someone_elses_project_is_not_found(
    client: httpx.AsyncClient, project_id: int
) -> None:
    client.cookies.clear()
    await sign_up(client, username="other", email="other@example.com")

    response = await _complete(client, project_id)

    assert response.status_code == 404
    assert response.json()["code"] == "project_not_found"


# --- Mark in progress (the reverse transition) ----------------------------------------


async def test_reopen_clears_the_date_and_keeps_the_price(
    client: httpx.AsyncClient, project_id: int
) -> None:
    await _complete(client, project_id, sale_price_cents=8500)

    response = await client.post(f"{PROJECTS}/{project_id}/reopen")

    assert response.status_code == 200
    data = response.json()
    assert (data["is_complete"], data["completed_on"], data["sale_price_cents"]) == (
        False,
        None,
        8500,
    )


async def test_reopen_a_project_in_progress_is_refused(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await client.post(f"{PROJECTS}/{project_id}/reopen")

    assert response.status_code == 409
    assert response.json()["code"] == "project_not_complete"


# --- Editing price and date --------------------------------------------------------


async def test_patch_sets_and_clears_the_sale_price_without_touching_the_name(
    client: httpx.AsyncClient, project_id: int
) -> None:
    set_ = await client.patch(f"{PROJECTS}/{project_id}", json={"sale_price_cents": 4999})
    renamed = await client.patch(f"{PROJECTS}/{project_id}", json={"name": "Winter dress"})
    cleared = await client.patch(f"{PROJECTS}/{project_id}", json={"sale_price_cents": None})

    assert set_.status_code == 200
    assert set_.json()["sale_price_cents"] == 4999
    assert renamed.json()["sale_price_cents"] == 4999
    assert cleared.json()["sale_price_cents"] is None
    assert cleared.json()["name"] == "Winter dress"


@pytest.mark.parametrize("cents", [-1, MAX_SALE_PRICE_CENTS + 1, 12.5])
async def test_a_price_out_of_range_fails_validation(
    client: httpx.AsyncClient, project_id: int, cents: float
) -> None:
    response = await client.patch(f"{PROJECTS}/{project_id}", json={"sale_price_cents": cents})

    assert response.status_code == 422


async def test_the_date_of_a_complete_project_can_be_changed(
    client: httpx.AsyncClient, project_id: int
) -> None:
    await _complete(client, project_id)

    response = await client.patch(f"{PROJECTS}/{project_id}", json={"completed_on": "2026-12-01"})

    assert response.status_code == 200
    assert response.json()["completed_on"] == "2026-12-01"
    assert response.json()["is_complete"] is True


async def test_a_date_on_a_project_in_progress_is_refused(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await client.patch(f"{PROJECTS}/{project_id}", json={"completed_on": "2026-12-01"})

    assert response.status_code == 409
    assert response.json()["code"] == "project_not_complete"
    assert (await client.get(f"{PROJECTS}/{project_id}")).json()["is_complete"] is False


# --- is_complete is derived, never stored -----------------------------------------------


async def test_is_complete_is_worked_out_from_the_completion_date(
    client: httpx.AsyncClient, project_id: int, session_factory: sessionmaker[Session]
) -> None:
    with session_factory() as db:
        project = db.scalars(select(Project).where(Project.id == project_id)).one()
        assert "is_complete" not in Project.__table__.columns
        assert project.is_complete is False
        project.completed_on = date(2026, 12, 5)
        db.commit()

    data = (await client.get(f"{PROJECTS}/{project_id}")).json()

    assert data["is_complete"] is True


# --- The Projects page filter and search ---------------------------------------------


async def test_list_filters_by_status_and_searches_names(
    client: httpx.AsyncClient, project_id: int
) -> None:
    shirt = await _new(client, "Linen shirt")
    await _new(client, "Holiday outfit")
    await _complete(client, project_id)
    await _complete(client, shirt)

    def names(response: httpx.Response) -> list[str]:
        return sorted(p["name"] for p in response.json()["items"])

    done = await client.get(PROJECTS, params={"status": "completed"})
    going = await client.get(PROJECTS, params={"status": "in_progress"})
    every = await client.get(PROJECTS)
    found = await client.get(PROJECTS, params={"status": "completed", "q": "LINEN"})

    assert names(done) == ["Fall dress", "Linen shirt"]
    assert done.json()["total"] == 2
    assert names(going) == ["Holiday outfit"]
    assert names(every) == ["Fall dress", "Holiday outfit", "Linen shirt"]
    assert names(found) == ["Linen shirt"]


async def test_an_unknown_status_fails_validation(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await client.get(PROJECTS, params={"status": "archived"})

    assert response.status_code == 422


# --- Photos of the finished make --------------------------------------------------------


async def test_add_a_photo_returns_201_location_and_shape(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await _add_photo(client, project_id)

    assert response.status_code == 201
    data = response.json()
    assert set(data) == PHOTO_FIELDS
    assert (data["project_id"], data["width"], data["height"]) == (project_id, 40, 30)
    assert response.headers["location"] == f"{PROJECTS}/{project_id}/photos/{data['id']}"
    assert data["image_url"] == f"{PROJECTS}/{project_id}/photos/{data['id']}/image"


async def test_a_heic_photo_is_stored_and_served_as_jpeg(
    client: httpx.AsyncClient, project_id: int
) -> None:
    added = (await _add_photo(client, project_id, HEIC_PHOTO, "IMG_0001.HEIC")).json()

    image = await client.get(added["image_url"])

    assert image.status_code == 200
    assert image.headers["content-type"] == "image/jpeg"
    picture = Image.open(io.BytesIO(image.content))
    assert (picture.format, picture.size) == ("JPEG", (64, 48))


async def test_a_huge_photo_is_scaled_down(client: httpx.AsyncClient, project_id: int) -> None:
    data = (await _add_photo(client, project_id, photo(4800, 1200))).json()

    assert (data["width"], data["height"]) == (2400, 600)


async def test_photos_can_be_added_to_a_complete_project(
    client: httpx.AsyncClient, project_id: int
) -> None:
    await _complete(client, project_id)

    response = await _add_photo(client, project_id)

    assert response.status_code == 201


async def test_a_pdf_is_not_a_photo(client: httpx.AsyncClient, project_id: int) -> None:
    response = await _add_photo(client, project_id, MINIMAL_PDF, "pattern.pdf")

    assert response.status_code == 422
    assert response.json()["code"] == "not_a_photo"


async def test_a_photo_over_the_pixel_cap_is_refused(
    client: httpx.AsyncClient, project_id: int
) -> None:
    response = await _add_photo(client, project_id, photo(8000, 7000))

    assert response.status_code == 413
    assert response.json()["code"] == "image_too_large"


async def test_a_project_holds_a_limited_number_of_photos(
    client: httpx.AsyncClient, project_id: int, storage_dir: Path
) -> None:
    for _ in range(MAX_PHOTOS_PER_PROJECT):
        assert (await _add_photo(client, project_id)).status_code == 201

    response = await _add_photo(client, project_id)

    assert response.status_code == 409
    assert response.json()["code"] == "too_many_project_photos"
    assert len(stored_files(storage_dir)) == MAX_PHOTOS_PER_PROJECT


async def test_list_photos_in_the_order_added(client: httpx.AsyncClient, project_id: int) -> None:
    first = (await _add_photo(client, project_id, photo(10, 10))).json()
    second = (await _add_photo(client, project_id, photo(20, 10))).json()

    response = await client.get(f"{PROJECTS}/{project_id}/photos")

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [p["id"] for p in data["items"]] == [first["id"], second["id"]]
    assert data["total"] == 2


async def test_delete_a_photo_removes_it_and_its_file(
    client: httpx.AsyncClient, project_id: int, storage_dir: Path
) -> None:
    added = (await _add_photo(client, project_id)).json()

    response = await client.delete(f"{PROJECTS}/{project_id}/photos/{added['id']}")

    assert response.status_code == 204
    assert (await client.get(f"{PROJECTS}/{project_id}/photos")).json()["items"] == []
    assert (await client.get(added["image_url"])).status_code == 404
    assert stored_files(storage_dir) == []


async def test_a_photo_in_another_project_is_not_found(
    client: httpx.AsyncClient, project_id: int
) -> None:
    other = await _new(client, "Linen shirt")
    added = (await _add_photo(client, project_id)).json()

    response = await client.delete(f"{PROJECTS}/{other}/photos/{added['id']}")

    assert response.status_code == 404
    assert response.json()["code"] == "project_photo_not_found"


async def test_someone_elses_photos_are_not_found(
    client: httpx.AsyncClient, project_id: int
) -> None:
    added = (await _add_photo(client, project_id)).json()
    client.cookies.clear()
    await sign_up(client, username="other", email="other@example.com")

    listed = await client.get(f"{PROJECTS}/{project_id}/photos")
    image = await client.get(added["image_url"])
    adding = await _add_photo(client, project_id)

    assert [r.status_code for r in (listed, image, adding)] == [404, 404, 404]
    assert listed.json()["code"] == "project_not_found"


async def test_a_gif_is_not_a_photo(client: httpx.AsyncClient, project_id: int) -> None:
    response = await _add_photo(client, project_id, photo(image_format="GIF"), "dress.gif")

    assert response.status_code == 422
    assert response.json()["code"] == "not_a_photo"


async def test_a_cut_off_photo_is_reported_as_unreadable(
    client: httpx.AsyncClient, project_id: int, storage_dir: Path
) -> None:
    whole = photo(400, 300, "JPEG")

    response = await _add_photo(client, project_id, whole[: len(whole) // 2], "cut.jpg")

    assert response.status_code == 422
    assert response.json()["code"] == "unreadable_image"
    assert stored_files(storage_dir) == []
