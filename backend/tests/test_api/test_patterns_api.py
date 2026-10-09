from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from app.api.v1.dependencies import get_max_upload_bytes
from tests.conftest import MINIMAL_PDF, sign_up, stored_files, upload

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
        "file_size_bytes",
        "original_filename",
        "created_at",
    }
    assert data["title"] == "Chloe Dress"
    assert data["designer"] == "Made for Mermaids"
    assert data["file_size_bytes"] == len(MINIMAL_PDF)
    assert data["original_filename"] == "sarah.pdf"


@pytest.mark.parametrize("designer", [None, "", "   "])
async def test_upload_without_designer_stores_null(
    signed_in: httpx.AsyncClient, designer: str | None
) -> None:
    response = await upload(signed_in, designer=designer)

    assert response.status_code == 201
    assert response.json()["designer"] is None


async def test_upload_trims_title_whitespace(signed_in: httpx.AsyncClient) -> None:
    response = await upload(signed_in, title="  Chloe  ")

    assert response.json()["title"] == "Chloe"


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
        "detail": "That file is not a PDF. Choose a PDF file.",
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
    assert response.json() == {"code": "file_too_large", "detail": "PDFs can be at most 2 MB."}
    assert stored_files(storage_dir) == []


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
