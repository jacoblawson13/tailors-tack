"""GET /patterns/{id}/file?drawings=true: a print copy with her lines on its pages."""

import io

import httpx
import pytest
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream

from tests.conftest import MINIMAL_PDF, sign_up, upload


def _pdf(pages: int = 2) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=600, height=800)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _strokes_on(pdf: bytes, page_number: int) -> int:
    reader = PdfReader(io.BytesIO(pdf))
    contents = reader.pages[page_number - 1].get_contents()
    if contents is None:
        return 0
    return sum(op == b"S" for _, op in ContentStream(contents, reader).operations)


async def _pattern_with_a_line(client: httpx.AsyncClient, content: bytes) -> int:
    await sign_up(client)
    pattern_id: int = (await upload(client, content=content)).json()["id"]
    drawn = await client.post(
        f"/api/v1/patterns/{pattern_id}/strokes",
        json={
            "page_number": 2,
            "points": [[0.1, 0.1], [0.5, 0.5]],
            "color": "#d81b60",
            "width": 0.01,
        },
    )
    assert drawn.status_code == 201
    return pattern_id


@pytest.mark.anyio
async def test_with_drawings_returns_a_pdf_with_her_lines_on_their_page(
    client: httpx.AsyncClient,
) -> None:
    pattern_id = await _pattern_with_a_line(client, _pdf())

    response = await client.get(f"/api/v1/patterns/{pattern_id}/file", params={"drawings": True})

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == 'inline; filename="sarah.pdf"'
    # Built fresh each time, so a browser never shows an older copy.
    assert response.headers["cache-control"] == "no-store"
    assert _strokes_on(response.content, 1) == 0
    assert _strokes_on(response.content, 2) == 1


@pytest.mark.anyio
async def test_without_drawings_the_file_is_unchanged(client: httpx.AsyncClient) -> None:
    original = _pdf()
    pattern_id = await _pattern_with_a_line(client, original)

    response = await client.get(f"/api/v1/patterns/{pattern_id}/file")

    assert response.status_code == 200
    assert response.content == original


@pytest.mark.anyio
async def test_with_drawings_for_another_users_pattern_returns_404(
    client: httpx.AsyncClient,
) -> None:
    pattern_id = await _pattern_with_a_line(client, _pdf())
    client.cookies.clear()
    await sign_up(client, username="someone_else", email="else@example.com")

    response = await client.get(f"/api/v1/patterns/{pattern_id}/file", params={"drawings": True})

    assert response.status_code == 404
    assert response.json()["code"] == "pattern_not_found"


@pytest.mark.anyio
async def test_with_drawings_on_a_file_that_cannot_be_opened_returns_422(
    client: httpx.AsyncClient,
) -> None:
    # Our upload check accepts this as a PDF, but it has no pages to draw on.
    pattern_id = await _pattern_with_a_line(client, MINIMAL_PDF)

    response = await client.get(f"/api/v1/patterns/{pattern_id}/file", params={"drawings": True})

    assert response.status_code == 422
    assert response.json()["code"] == "drawings_not_printable"
    assert "without drawings" in response.json()["detail"]


@pytest.mark.anyio
async def test_drawings_must_be_true_or_false(client: httpx.AsyncClient) -> None:
    pattern_id = await _pattern_with_a_line(client, _pdf())

    response = await client.get(f"/api/v1/patterns/{pattern_id}/file", params={"drawings": "maybe"})

    assert response.status_code == 422
