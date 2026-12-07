from datetime import datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.orm import Session, sessionmaker

from app.api.v1.dependencies import get_file_store, get_max_upload_bytes
from app.models.pattern import Pattern
from app.models.types import utc_now
from app.repositories.file_store import LocalFileStore, SupabaseFileStore
from app.services import image_to_pdf
from tests.conftest import (
    HEIC_PHOTO,
    MINIMAL_PDF,
    pdf_pages,
    photo,
    sign_up,
    stored_files,
    upload,
)

pytestmark = pytest.mark.anyio


@pytest.fixture
async def signed_in(client: httpx.AsyncClient) -> httpx.AsyncClient:
    await sign_up(client)
    return client


async def _switch_to_new_user(client: httpx.AsyncClient) -> None:
    client.cookies.clear()
    await sign_up(client, username="other_user", email="other@example.com")


# --- POST /api/v1/patterns -----------------------------------------------------


async def test_upload_returns_201_with_location_and_pattern(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, title="Chloe Dress", designer="Made for Mermaids")

    assert response.status_code == 201
    data = response.json()
    assert response.headers["location"] == f"/api/v1/patterns/{data['id']}"
    assert set(data) == {
        "id",
        "title",
        "designer",
        "designer_tags",
        "kind",
        "kind_name",
        "file_size_bytes",
        "file_revision",
        "original_filename",
        "last_viewed_page",
        "available_offline",
        "group_id",
        "group_name",
        "created_at",
        "deleted_at",
        "purge_at",
    }
    assert data["title"] == "Chloe Dress"
    assert data["designer"] == "Made for Mermaids"
    assert data["designer_tags"] == []
    # Left out, a PDF is a pattern, as every upload was before kinds existed.
    assert data["kind"] == "pattern"
    assert data["kind_name"] is None
    assert data["file_size_bytes"] == len(MINIMAL_PDF)
    assert isinstance(data["file_revision"], str)
    assert len(data["file_revision"]) == 64
    reread = await signed_in.get(f"/api/v1/patterns/{data['id']}")
    assert reread.json()["file_revision"] == data["file_revision"]
    assert data["original_filename"] == "sarah.pdf"
    assert data["last_viewed_page"] is None


@pytest.mark.parametrize("designer", [None, "", "   "])
async def test_upload_without_designer_stores_null(
    signed_in: httpx.AsyncClient, designer: str | None
) -> None:
    response = await upload(signed_in, designer=designer)

    assert response.status_code == 201
    assert response.json()["designer"] is None


@pytest.mark.parametrize("kind", ["pattern", "instructions", "projector_file", "other"])
async def test_upload_saves_what_the_pdf_is(signed_in: httpx.AsyncClient, kind: str) -> None:
    response = await upload(signed_in, kind=kind)

    assert response.status_code == 201
    assert response.json()["kind"] == kind
    reread = await signed_in.get(f"/api/v1/patterns/{response.json()['id']}")
    assert reread.json()["kind"] == kind


@pytest.mark.parametrize("kind", ["Instructions", "printable", "projector"])
async def test_upload_with_an_unknown_kind_returns_422_and_stores_nothing(
    signed_in: httpx.AsyncClient, storage_dir: Path, kind: str
) -> None:
    response = await upload(signed_in, kind=kind)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert stored_files(storage_dir) == []


async def test_upload_of_other_keeps_her_name_for_the_type(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, kind="other", kind_name="  Fabric chart  ")

    assert response.status_code == 201
    assert (response.json()["kind"], response.json()["kind_name"]) == ("other", "Fabric chart")


@pytest.mark.parametrize(("kind", "kind_name"), [("other", "   "), ("instructions", "Chart")])
async def test_upload_keeps_no_type_name_when_blank_or_not_other(
    signed_in: httpx.AsyncClient, kind: str, kind_name: str
) -> None:
    response = await upload(signed_in, kind=kind, kind_name=kind_name)

    assert response.status_code == 201
    assert (response.json()["kind"], response.json()["kind_name"]) == (kind, None)


async def test_upload_with_a_type_name_over_50_characters_returns_422(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    response = await upload(signed_in, kind="other", kind_name="x" * 51)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert stored_files(storage_dir) == []


async def test_upload_trims_title_whitespace(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, title="  Chloe  ")

    assert response.json()["title"] == "Chloe"


async def test_upload_saves_designer_tags(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, designer_tags=["Bridal", "Made by Me", "Weekend"])

    assert response.status_code == 201
    assert response.json()["designer_tags"] == ["Bridal", "Made by Me", "Weekend"]


async def test_upload_rejects_blank_designer_tag(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, designer_tags=["   "])

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_upload_rejects_duplicate_designer_tags(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, designer_tags=["Bridal", "bridal"])

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_upload_when_signed_out_returns_401_and_stores_nothing(
    client: httpx.AsyncClient, storage_dir: Path
) -> None:
    response = await upload(client)

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"
    assert stored_files(storage_dir) == []


async def test_upload_with_duplicate_title_returns_409(signed_in: httpx.AsyncClient) -> None:
    await upload(signed_in, title="Chloe")

    response = await upload(signed_in, title="Chloe")

    assert response.status_code == 409
    assert response.json() == {
        "code": "duplicate_title",
        "detail": "You already have a pattern called 'Chloe'. Choose a different title.",
    }


@pytest.mark.parametrize("title", [None, "", "   ", "x" * 201])
async def test_upload_with_missing_or_bad_title_returns_422(
    signed_in: httpx.AsyncClient, title: str | None
) -> None:
    response = await upload(signed_in, title=title)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert response.json()["detail"].startswith("body.title:")


async def test_upload_without_file_returns_422(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.post("/api/v1/patterns", data={"title": "Chloe"})

    assert response.status_code == 422
    assert response.json()["detail"].startswith("body.file:")


async def test_upload_of_non_pdf_returns_422_not_a_pdf(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    response = await upload(signed_in, content=b"\x89PNG\r\n\x1a\n", filename="photo.pdf")

    assert response.status_code == 422
    assert response.json() == {
        "code": "not_a_pdf",
        "detail": "That file is not a PDF or a photo. Choose a PDF, JPG, PNG or HEIC file.",
    }
    assert stored_files(storage_dir) == []


async def _upload_files(
    client: httpx.AsyncClient, *files: tuple[str, bytes, str]
) -> httpx.Response:
    return await client.post(
        "/api/v1/patterns",
        data={"title": "Photos"},
        files=[("file", file) for file in files],
    )


async def test_upload_of_several_photos_returns_201_with_one_pdf(
    signed_in: httpx.AsyncClient,
) -> None:
    response = await _upload_files(
        signed_in,
        ("IMG_1.HEIC", HEIC_PHOTO, "image/heic"),
        ("IMG_2.jpg", photo(30, 60, "JPEG"), "image/jpeg"),
    )

    assert response.status_code == 201
    data = response.json()
    assert response.headers["location"] == f"/api/v1/patterns/{data['id']}"
    assert data["original_filename"] == "IMG_1.pdf"
    pdf = await signed_in.get(f"/api/v1/patterns/{data['id']}/file")
    assert pdf.headers["content-type"] == "application/pdf"
    assert [p.size for _, _, p in pdf_pages(pdf.content)] == [(64, 48), (30, 60)]
    assert data["file_size_bytes"] == len(pdf.content)


async def test_upload_of_a_pdf_with_a_photo_returns_422_pdf_not_alone(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    response = await _upload_files(
        signed_in,
        ("sarah.pdf", MINIMAL_PDF, "application/pdf"),
        ("IMG_1.png", photo(), "image/png"),
    )

    assert response.status_code == 422
    assert response.json() == {
        "code": "pdf_not_alone",
        "detail": "Add a PDF on its own. Only photos can be combined into one PDF.",
    }
    assert stored_files(storage_dir) == []


async def test_upload_of_a_damaged_photo_returns_422_unreadable_image(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    whole = photo(200, 200, "JPEG")

    response = await _upload_files(signed_in, ("IMG_1.jpg", whole[: len(whole) // 2], "image/jpeg"))

    assert response.status_code == 422
    assert response.json()["code"] == "unreadable_image"
    assert stored_files(storage_dir) == []


async def test_upload_of_a_photo_over_the_pixel_limit_returns_413(
    signed_in: httpx.AsyncClient, storage_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(image_to_pdf, "MAX_PIXELS", 1_000_000)

    response = await _upload_files(signed_in, ("big.png", photo(1001, 1000), "image/png"))

    assert response.status_code == 413
    assert response.json() == {
        "code": "image_too_large",
        "detail": "big.png is over 1 megapixels. Choose a smaller photo.",
    }
    assert stored_files(storage_dir) == []


async def test_upload_over_the_size_limit_returns_413(
    app: FastAPI, client: httpx.AsyncClient, storage_dir: Path
) -> None:
    # Lower the 100 MB limit to 2 MB so the test does not have to send 100 MB.
    app.dependency_overrides[get_max_upload_bytes] = lambda: 2 * 1024 * 1024
    await sign_up(client)

    response = await upload(client, content=MINIMAL_PDF + b"x" * (2 * 1024 * 1024))

    assert response.status_code == 413
    assert response.json() == {"code": "file_too_large", "detail": "Files can be at most 2 MB."}
    assert stored_files(storage_dir) == []


async def test_upload_the_storage_host_refuses_returns_503_and_keeps_nothing(
    app: FastAPI, client: httpx.AsyncClient, storage_dir: Path
) -> None:
    # Supabase's free plan refuses files over 50 MB with a 413, below our 100 MB limit.
    refusing = httpx.Client(
        base_url="https://project.supabase.co",
        transport=httpx.MockTransport(lambda _request: httpx.Response(413)),
    )
    app.dependency_overrides[get_file_store] = lambda: SupabaseFileStore(
        refusing, "patterns", LocalFileStore(storage_dir)
    )
    await sign_up(client)

    response = await upload(client)

    assert response.status_code == 503
    assert response.json() == {
        "code": "file_storage_unavailable",
        "detail": "The file could not be saved or opened right now. Try again in a minute.",
    }
    assert stored_files(storage_dir) == []
    assert (await client.get("/api/v1/patterns")).json()["total"] == 0


# --- GET /api/v1/patterns ------------------------------------------------------


async def test_list_returns_standard_envelope_newest_first(signed_in: httpx.AsyncClient) -> None:
    await upload(signed_in, title="First")
    await upload(signed_in, title="Second")

    response = await signed_in.get("/api/v1/patterns")

    assert response.status_code == 200
    data = response.json()
    assert set(data) == {"items", "total", "page", "page_size"}
    assert [p["title"] for p in data["items"]] == ["Second", "First"]
    assert (data["total"], data["page"], data["page_size"]) == (2, 1, 25)


async def test_list_designer_tags_returns_reusable_tags_for_this_user(
    signed_in: httpx.AsyncClient,
) -> None:
    await upload(signed_in, designer_tags=["Bridal", "Made by Me"])
    await upload(signed_in, title="Weekend pattern", designer_tags=["Bridal", "Weekend"])

    response = await signed_in.get("/api/v1/patterns/designer-tags")

    assert response.status_code == 200
    assert response.json() == {
        "items": [{"tag": "Bridal"}, {"tag": "Made by Me"}, {"tag": "Weekend"}],
        "total": 3,
        "page": 1,
        "page_size": 25,
    }


async def test_list_kind_names_offers_her_own_types_once_each_a_to_z(
    signed_in: httpx.AsyncClient,
) -> None:
    await upload(signed_in, title="One", kind="other", kind_name="Sizing guide")
    await upload(signed_in, title="Two", kind="other", kind_name="fabric chart")
    await upload(signed_in, title="Three", kind="other", kind_name="Sizing Guide")
    await upload(signed_in, title="Four", kind="instructions")
    gone = (await upload(signed_in, title="Five", kind="other", kind_name="Old type")).json()
    await signed_in.delete(f"/api/v1/patterns/{gone['id']}")

    response = await signed_in.get("/api/v1/patterns/kind-names")

    assert response.status_code == 200
    assert response.json() == {
        "items": [{"name": "fabric chart"}, {"name": "Sizing guide"}],
        "total": 2,
        "page": 1,
        "page_size": 25,
    }


async def test_list_kind_names_searches_pages_and_never_shows_another_users(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    await upload(client, title="Theirs", kind="other", kind_name="Secret type")
    await _switch_to_new_user(client)
    for name in ("Chart A", "Chart B", "Guide"):
        await upload(client, title=name, kind="other", kind_name=name)

    searched = (await client.get("/api/v1/patterns/kind-names", params={"q": "chart"})).json()
    second = (
        await client.get("/api/v1/patterns/kind-names", params={"page": 2, "page_size": 2})
    ).json()
    bad = await client.get("/api/v1/patterns/kind-names", params={"page_size": 101})

    assert [item["name"] for item in searched["items"]] == ["Chart A", "Chart B"]
    assert (second["items"], second["total"]) == ([{"name": "Guide"}], 3)
    assert bad.status_code == 422


async def test_list_kind_names_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/patterns/kind-names")

    assert response.status_code == 401


async def test_list_designer_tags_does_not_include_other_users_tags(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    await upload(client, designer_tags=["Private"])
    await _switch_to_new_user(client)

    response = await client.get("/api/v1/patterns/designer-tags")

    assert response.json()["items"] == []
    assert response.json()["total"] == 0


async def test_list_designer_tags_supports_search_and_paging(
    signed_in: httpx.AsyncClient,
) -> None:
    await upload(signed_in, designer_tags=["Bridal", "Made by Me", "Weekend"])

    response = await signed_in.get(
        "/api/v1/patterns/designer-tags",
        params={"q": "e", "sort": "tag", "page": 2, "page_size": 1},
    )

    assert response.json() == {
        "items": [{"tag": "Weekend"}],
        "total": 2,
        "page": 2,
        "page_size": 1,
    }


async def test_list_never_includes_another_users_patterns(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    await upload(client, title="Sarah's Sweater")
    await _switch_to_new_user(client)
    await upload(client, title="Other's Hat")

    response = await client.get("/api/v1/patterns")

    assert [p["title"] for p in response.json()["items"]] == ["Other's Hat"]
    assert response.json()["total"] == 1


async def test_list_for_new_user_is_empty(signed_in: httpx.AsyncClient) -> None:
    response = await signed_in.get("/api/v1/patterns")

    assert response.json() == {"items": [], "total": 0, "page": 1, "page_size": 25}


async def test_list_supports_q_sort_and_paging(signed_in: httpx.AsyncClient) -> None:
    for title in ["Hat C", "Scarf", "Hat A", "Hat B"]:
        await upload(signed_in, title=title)

    response = await signed_in.get(
        "/api/v1/patterns", params={"q": "hat", "sort": "title", "page": 2, "page_size": 2}
    )

    data = response.json()
    assert [p["title"] for p in data["items"]] == ["Hat C"]
    assert (data["total"], data["page"], data["page_size"]) == (3, 2, 2)


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"sort": "file_key"}, "query.sort"),
        ({"page": 0}, "query.page"),
        ({"page_size": 0}, "query.page_size"),
        ({"page_size": 101}, "query.page_size"),
        ({"q": "x" * 201}, "query.q"),
    ],
)
async def test_list_rejects_bad_query_params_with_422(
    signed_in: httpx.AsyncClient, params: dict[str, object], field: str
) -> None:
    response = await signed_in.get("/api/v1/patterns", params=params)

    assert response.status_code == 422
    assert response.json()["detail"].startswith(f"{field}:")


async def test_list_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/patterns")

    assert response.status_code == 401


# --- GET /api/v1/patterns/{id} -------------------------------------------------


async def test_read_own_pattern_returns_200(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe")).json()

    response = await signed_in.get(f"/api/v1/patterns/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


async def test_update_designer_tags_replaces_saved_tags(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, designer_tags=["Bridal", "Weekend"])).json()

    response = await signed_in.put(
        f"/api/v1/patterns/{created['id']}/designer-tags",
        json={"designer_tags": ["Couture", "Made by Me"]},
    )

    assert response.status_code == 200
    assert response.json()["designer_tags"] == ["Couture", "Made by Me"]
    reread = await signed_in.get(f"/api/v1/patterns/{created['id']}")
    assert reread.json()["designer_tags"] == ["Couture", "Made by Me"]


async def test_update_designer_tags_can_remove_all_tags(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, designer_tags=["Bridal"])).json()

    response = await signed_in.put(
        f"/api/v1/patterns/{created['id']}/designer-tags",
        json={"designer_tags": []},
    )

    assert response.status_code == 200
    assert response.json()["designer_tags"] == []
    suggestions = await signed_in.get("/api/v1/patterns/designer-tags")
    assert suggestions.json()["items"] == []


async def test_update_designer_tags_rejects_duplicates_without_case_sensitivity(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()

    response = await signed_in.put(
        f"/api/v1/patterns/{created['id']}/designer-tags",
        json={"designer_tags": ["Bridal", "bridal"]},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_update_designer_tags_does_not_expose_another_users_pattern(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)

    response = await client.put(
        f"/api/v1/patterns/{theirs['id']}/designer-tags",
        json={"designer_tags": ["Bridal"]},
    )

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_read_own_pattern_file_returns_pdf_inline(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe", filename="chloe.pdf")).json()

    response = await signed_in.get(f"/api/v1/patterns/{created['id']}/file")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.headers["content-disposition"].startswith('inline; filename="chloe.pdf"')
    assert response.headers["x-frame-options"] == "SAMEORIGIN"
    assert "frame-ancestors 'self'" in response.headers["content-security-policy"]
    assert response.content == MINIMAL_PDF


async def test_read_own_pattern_file_with_unicode_filename_is_sanitized(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in, title="Chloe", filename="chloé-pattern.pdf")).json()

    response = await signed_in.get(f"/api/v1/patterns/{created['id']}/file")

    assert response.status_code == 200
    disposition = response.headers["content-disposition"]
    assert disposition.startswith('inline; filename="chloe-pattern.pdf"')
    assert response.content == MINIMAL_PDF


async def test_read_another_users_pattern_returns_404(client: httpx.AsyncClient) -> None:
    """Same answer as a pattern that does not exist, so ids reveal nothing."""
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)

    response = await client.get(f"/api/v1/patterns/{theirs['id']}")
    missing = await client.get("/api/v1/patterns/999999")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"
    assert missing.status_code == 404
    assert missing.json()["code"] == "pattern_not_found"


async def test_read_pattern_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/patterns/1")

    assert response.status_code == 401


async def test_read_another_users_pattern_file_returns_404(client: httpx.AsyncClient) -> None:
    """Her PDF is never served to someone else, and the answer matches a missing id."""
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)

    response = await client.get(f"/api/v1/patterns/{theirs['id']}/file")
    missing = await client.get("/api/v1/patterns/999999/file")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"
    assert MINIMAL_PDF not in response.content
    assert missing.status_code == 404
    assert missing.json()["code"] == "pattern_not_found"


async def test_read_pattern_file_after_sign_out_returns_401(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()
    await signed_in.delete("/api/v1/sessions/current")

    response = await signed_in.get(f"/api/v1/patterns/{created['id']}/file")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


# --- PUT /api/v1/patterns/{id}/reading-position -------------------------------


async def test_update_reading_position_returns_200_and_persists(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in, title="Chloe")).json()

    response = await signed_in.put(
        f"/api/v1/patterns/{created['id']}/reading-position",
        json={"page": 12},
    )

    assert response.status_code == 200
    assert response.json()["last_viewed_page"] == 12

    reopened = await signed_in.get(f"/api/v1/patterns/{created['id']}")
    assert reopened.status_code == 200
    assert reopened.json()["last_viewed_page"] == 12


async def test_update_reading_position_replaces_previous_page(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()
    path = f"/api/v1/patterns/{created['id']}/reading-position"

    await signed_in.put(path, json={"page": 4})
    response = await signed_in.put(path, json={"page": 19})

    assert response.status_code == 200
    assert response.json()["last_viewed_page"] == 19


@pytest.mark.parametrize("page", [0, -1])
async def test_update_reading_position_rejects_invalid_page(
    signed_in: httpx.AsyncClient,
    page: int,
) -> None:
    created = (await upload(signed_in)).json()

    response = await signed_in.put(
        f"/api/v1/patterns/{created['id']}/reading-position",
        json={"page": page},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert response.json()["detail"].startswith("body.page:")


async def test_update_reading_position_cannot_update_another_users_pattern(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)

    response = await client.put(
        f"/api/v1/patterns/{theirs['id']}/reading-position",
        json={"page": 8},
    )

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_update_reading_position_when_signed_out_returns_401(
    client: httpx.AsyncClient,
) -> None:
    response = await client.put(
        "/api/v1/patterns/1/reading-position",
        json={"page": 8},
    )

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


# --- Recently Deleted ----------------------------------------------------------


async def _recently_deleted(client: httpx.AsyncClient) -> dict[str, object]:
    response = await client.get("/api/v1/patterns", params={"deleted": "true"})
    assert response.status_code == 200
    data: dict[str, object] = response.json()
    return data


def _deleted_days_ago(factory: sessionmaker[Session], pattern_id: int, days: float) -> None:
    with factory() as db:
        db.execute(
            update(Pattern)
            .where(Pattern.id == pattern_id)
            .values(deleted_at=utc_now() - timedelta(days=days))
        )
        db.commit()


async def test_delete_returns_204_and_moves_pattern_to_recently_deleted(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in, title="Chloe")).json()

    response = await signed_in.delete(f"/api/v1/patterns/{created['id']}")

    assert response.status_code == 204
    assert response.content == b""
    assert (await signed_in.get(f"/api/v1/patterns/{created['id']}")).status_code == 404
    assert (await signed_in.get("/api/v1/patterns")).json()["total"] == 0
    trash = await _recently_deleted(signed_in)
    assert trash["total"] == 1
    [item] = trash["items"]  # type: ignore[misc]
    assert item["title"] == "Chloe"
    deleted_at = datetime.fromisoformat(item["deleted_at"])
    assert datetime.fromisoformat(item["purge_at"]) == deleted_at + timedelta(days=30)


async def test_deleted_patterns_clips_and_file_are_hidden_too(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()
    await signed_in.delete(f"/api/v1/patterns/{created['id']}")

    for path in ("file", "clips", "whiteboards"):
        response = await signed_in.get(f"/api/v1/patterns/{created['id']}/{path}")
        assert response.status_code == 404
        assert response.json()["code"] == "pattern_not_found"


async def test_delete_missing_deleted_or_another_users_pattern_returns_404(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)
    mine = (await upload(client)).json()
    await client.delete(f"/api/v1/patterns/{mine['id']}")

    for pattern_id in (theirs["id"], mine["id"], 999999):
        response = await client.delete(f"/api/v1/patterns/{pattern_id}")
        assert response.status_code == 404
        assert response.json() == {
            "code": "pattern_not_found",
            "detail": f"Pattern {pattern_id} does not exist.",
        }


async def test_delete_when_signed_out_returns_401(client: httpx.AsyncClient) -> None:
    response = await client.delete("/api/v1/patterns/1")

    assert response.status_code == 401
    assert response.json()["code"] == "not_authenticated"


async def test_recently_deleted_never_shows_another_users_patterns(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await client.delete(f"/api/v1/patterns/{theirs['id']}")
    await _switch_to_new_user(client)

    assert (await _recently_deleted(client))["total"] == 0


async def test_recently_deleted_drops_patterns_after_thirty_days(
    signed_in: httpx.AsyncClient, session_factory: sessionmaker[Session]
) -> None:
    created = (await upload(signed_in)).json()
    await signed_in.delete(f"/api/v1/patterns/{created['id']}")
    _deleted_days_ago(session_factory, created["id"], 30)

    assert (await _recently_deleted(signed_in))["total"] == 0
    response = await signed_in.post(f"/api/v1/patterns/{created['id']}/restore")
    assert response.status_code == 404


async def test_restore_returns_200_and_the_pattern_is_back(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in, title="Chloe")).json()
    await signed_in.delete(f"/api/v1/patterns/{created['id']}")

    response = await signed_in.post(f"/api/v1/patterns/{created['id']}/restore")

    assert response.status_code == 200
    data = response.json()
    assert data["id"] == created["id"]
    assert data["title"] == "Chloe"
    assert data["deleted_at"] is None
    assert data["purge_at"] is None
    assert (await signed_in.get(f"/api/v1/patterns/{created['id']}/file")).status_code == 200
    assert (await _recently_deleted(signed_in))["total"] == 0


async def test_restore_of_a_pattern_in_her_library_returns_409(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()

    response = await signed_in.post(f"/api/v1/patterns/{created['id']}/restore")

    assert response.status_code == 409
    assert response.json()["code"] == "pattern_not_deleted"


async def test_restore_of_another_users_pattern_returns_404(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await client.delete(f"/api/v1/patterns/{theirs['id']}")
    await _switch_to_new_user(client)

    response = await client.post(f"/api/v1/patterns/{theirs['id']}/restore")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


async def test_upload_may_reuse_a_deleted_title_and_restore_then_needs_a_new_one(
    signed_in: httpx.AsyncClient,
) -> None:
    old = (await upload(signed_in, title="Chloe")).json()
    await signed_in.delete(f"/api/v1/patterns/{old['id']}")
    assert (await upload(signed_in, title="Chloe")).status_code == 201

    clash = await signed_in.post(f"/api/v1/patterns/{old['id']}/restore")
    renamed = await signed_in.post(
        f"/api/v1/patterns/{old['id']}/restore", json={"title": "  Chloe (old)  "}
    )

    assert clash.status_code == 409
    assert clash.json()["code"] == "duplicate_title"
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Chloe (old)"


async def test_restore_with_a_blank_title_returns_422(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in)).json()
    await signed_in.delete(f"/api/v1/patterns/{created['id']}")

    response = await signed_in.post(
        f"/api/v1/patterns/{created['id']}/restore", json={"title": "   "}
    )

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_delete_forever_returns_204_and_removes_the_file(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    created = (await upload(signed_in)).json()
    await signed_in.delete(f"/api/v1/patterns/{created['id']}")

    response = await signed_in.post(f"/api/v1/patterns/{created['id']}/delete-forever")

    assert response.status_code == 204
    assert stored_files(storage_dir) == []
    assert (await _recently_deleted(signed_in))["total"] == 0
    assert (await signed_in.post(f"/api/v1/patterns/{created['id']}/restore")).status_code == 404


async def test_delete_forever_of_a_pattern_in_her_library_returns_409(
    signed_in: httpx.AsyncClient, storage_dir: Path
) -> None:
    created = (await upload(signed_in)).json()

    response = await signed_in.post(f"/api/v1/patterns/{created['id']}/delete-forever")

    assert response.status_code == 409
    assert response.json()["code"] == "pattern_not_deleted"
    assert len(stored_files(storage_dir)) == 1


async def test_delete_forever_of_another_users_pattern_returns_404(
    client: httpx.AsyncClient, storage_dir: Path
) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await client.delete(f"/api/v1/patterns/{theirs['id']}")
    await _switch_to_new_user(client)

    response = await client.post(f"/api/v1/patterns/{theirs['id']}/delete-forever")

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"
    assert len(stored_files(storage_dir)) == 1


# --- PATCH /api/v1/patterns/{id} (product owner feedback, 2026-10-29) ------------


async def test_update_changes_title_and_designer(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe", designer="Old Designer")).json()

    response = await signed_in.patch(
        f"/api/v1/patterns/{created['id']}",
        json={"title": "  Chloe Dress  ", "designer": "Made for Mermaids"},
    )

    assert response.status_code == 200
    assert response.json() == {
        **created,
        "title": "Chloe Dress",
        "designer": "Made for Mermaids",
    }
    reread = await signed_in.get(f"/api/v1/patterns/{created['id']}")
    assert reread.json()["title"] == "Chloe Dress"


async def test_update_leaves_out_fields_it_was_not_given(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe", designer="Made for Mermaids")).json()

    response = await signed_in.patch(f"/api/v1/patterns/{created['id']}", json={"title": "Coat"})

    assert response.status_code == 200
    assert response.json()["designer"] == "Made for Mermaids"


@pytest.mark.parametrize("designer", [None, "", "   "])
async def test_update_can_clear_the_designer(
    signed_in: httpx.AsyncClient, designer: str | None
) -> None:
    created = (await upload(signed_in, designer="Made for Mermaids")).json()

    response = await signed_in.patch(
        f"/api/v1/patterns/{created['id']}", json={"designer": designer}
    )

    assert response.status_code == 200
    assert response.json()["designer"] is None
    assert response.json()["title"] == created["title"]


async def test_update_changes_what_the_pdf_is_and_nothing_else(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in, title="Chloe", designer="Made for Mermaids")).json()

    response = await signed_in.patch(
        f"/api/v1/patterns/{created['id']}", json={"kind": "instructions"}
    )

    assert response.status_code == 200
    assert response.json() == {**created, "kind": "instructions"}
    reread = await signed_in.get(f"/api/v1/patterns/{created['id']}")
    assert reread.json()["kind"] == "instructions"


async def test_update_to_other_names_the_type_and_back_to_pattern_drops_the_name(
    signed_in: httpx.AsyncClient,
) -> None:
    created = (await upload(signed_in)).json()
    url = f"/api/v1/patterns/{created['id']}"

    named = await signed_in.patch(url, json={"kind": "other", "kind_name": "Sizing guide"})
    # A name sent without a kind is ignored: the name goes with the kind.
    ignored = await signed_in.patch(url, json={"kind_name": "Something else"})
    back = await signed_in.patch(url, json={"kind": "pattern", "kind_name": "Sizing guide"})

    assert (named.json()["kind"], named.json()["kind_name"]) == ("other", "Sizing guide")
    assert ignored.json()["kind_name"] == "Sizing guide"
    assert (back.json()["kind"], back.json()["kind_name"]) == ("pattern", None)


async def test_update_to_its_own_title_is_allowed(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe")).json()

    response = await signed_in.patch(f"/api/v1/patterns/{created['id']}", json={"title": "Chloe"})

    assert response.status_code == 200


async def test_update_to_another_patterns_title_returns_409(signed_in: httpx.AsyncClient) -> None:
    created = (await upload(signed_in, title="Chloe")).json()
    await upload(signed_in, title="Sarah")

    response = await signed_in.patch(f"/api/v1/patterns/{created['id']}", json={"title": "Sarah"})

    assert response.status_code == 409
    assert response.json() == {
        "code": "duplicate_title",
        "detail": "You already have a pattern called 'Sarah'. Choose a different title.",
    }


@pytest.mark.parametrize(
    "body",
    [
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 201},
        {"designer": "x" * 201},
        {"kind": "printable"},
        {"kind": "Pattern"},
        {"kind": "other", "kind_name": "x" * 51},
    ],
)
async def test_update_with_a_blank_or_long_field_returns_422(
    signed_in: httpx.AsyncClient, body: dict[str, str]
) -> None:
    created = (await upload(signed_in)).json()

    response = await signed_in.patch(f"/api/v1/patterns/{created['id']}", json=body)

    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_update_of_another_users_pattern_returns_404(client: httpx.AsyncClient) -> None:
    await sign_up(client)
    theirs = (await upload(client)).json()
    await _switch_to_new_user(client)

    response = await client.patch(f"/api/v1/patterns/{theirs['id']}", json={"title": "Mine"})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"
