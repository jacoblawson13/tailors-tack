"""Split at upload: typed parts named "<title> - <type>", the whole file set aside."""

import httpx
import pytest
from sqlalchemy.orm import Session

from app.models.pattern import Pattern
from app.models.project import Project, ProjectPattern
from tests.conftest import sign_up, upload
from tests.test_api.test_split_api import sample_pdf


async def _source(client: httpx.AsyncClient, title: str = "Wrap Dress", pages: int = 6) -> int:
    await sign_up(client)
    response = await upload(client, title=title, content=sample_pdf(pages))
    assert response.status_code == 201
    return int(response.json()["id"])


@pytest.mark.anyio
async def test_parts_are_named_and_typed_and_the_whole_file_set_aside_on_request(
    client: httpx.AsyncClient, db_session: Session
) -> None:
    source = await _source(client)
    project = Project(owner_id=1, name="Summer")
    db_session.add(project)
    db_session.flush()
    db_session.add(ProjectPattern(project_id=project.id, pattern_id=source, size="12"))
    db_session.commit()

    # Page 6 is left out on purpose: a part list needn't cover every page.
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={
            "mode": "parts",
            "keep_original": False,
            "ranges": [
                {"start": 1, "end": 3, "kind": "pattern"},
                {"start": 4, "end": 4, "kind": "projector_file"},
                {"start": 5, "end": 5, "kind": "other", "kind_name": "Fabric chart"},
            ],
        },
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["original_replaced"] is True
    assert [(o["title"], o["start"], o["end"]) for o in body["outputs"]] == [
        ("Wrap Dress - Pattern", 1, 3),
        ("Wrap Dress - Projector file", 4, 4),
        ("Wrap Dress - Fabric chart", 5, 5),
    ]
    db_session.expire_all()
    parts = [db_session.get(Pattern, o["id"]) for o in body["outputs"]]
    assert [(p.kind, p.kind_name) for p in parts if p] == [
        ("pattern", None),
        ("projector_file", None),
        ("other", "Fabric chart"),
    ]
    original = db_session.get(Pattern, source)
    assert original is not None and original.deleted_at is not None
    for part in body["outputs"]:
        filing = db_session.get(ProjectPattern, (project.id, part["id"]))
        assert filing is not None and filing.size == "12"
    library = await client.get("/api/v1/patterns")
    assert sorted(item["title"] for item in library.json()["items"]) == [
        "Wrap Dress - Fabric chart",
        "Wrap Dress - Pattern",
        "Wrap Dress - Projector file",
    ]


@pytest.mark.anyio
async def test_a_type_used_twice_also_names_its_pages(client: httpx.AsyncClient) -> None:
    source = await _source(client)
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={
            "mode": "parts",
            "ranges": [
                {"start": 1, "end": 2, "kind": "pattern"},
                {"start": 3, "end": 3, "kind": "pattern"},
                {"start": 4, "end": 6, "kind": "instructions"},
            ],
        },
    )
    assert response.status_code == 201, response.text
    assert [o["title"] for o in response.json()["outputs"]] == [
        "Wrap Dress - Pattern (pages 1-2)",
        "Wrap Dress - Pattern (pages 3)",
        "Wrap Dress - Instructions",
    ]


@pytest.mark.anyio
async def test_every_part_needs_a_type(client: httpx.AsyncClient, db_session: Session) -> None:
    source = await _source(client)
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "parts", "ranges": [{"start": 1, "end": 2}]},
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    original = db_session.get(Pattern, source)
    assert original is not None and original.deleted_at is None


@pytest.mark.anyio
async def test_two_identical_parts_are_refused(client: httpx.AsyncClient) -> None:
    source = await _source(client)
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={
            "mode": "parts",
            "ranges": [
                {"start": 1, "end": 2, "kind": "pattern"},
                {"start": 1, "end": 2, "kind": "pattern"},
            ],
        },
    )
    assert response.status_code == 422
    assert response.json() == {
        "code": "invalid_content",
        "detail": "Two parts would have the same name.",
    }


@pytest.mark.anyio
async def test_a_part_name_already_in_the_library_is_refused(
    client: httpx.AsyncClient, db_session: Session
) -> None:
    source = await _source(client)
    taken = await upload(client, title="Wrap Dress - Pattern", content=sample_pdf(1))
    assert taken.status_code == 201
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "parts", "ranges": [{"start": 1, "end": 2, "kind": "pattern"}]},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "duplicate_title"
    original = db_session.get(Pattern, source)
    assert original is not None and original.deleted_at is None


@pytest.mark.anyio
async def test_a_title_too_long_for_its_part_names_is_refused(client: httpx.AsyncClient) -> None:
    source = await _source(client, title="T" * 190)
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "parts", "ranges": [{"start": 1, "end": 2, "kind": "projector_file"}]},
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "The title is too long to name the parts. Shorten it."


@pytest.mark.anyio
async def test_keep_original_leaves_the_whole_file_and_files_parts_alongside(
    client: httpx.AsyncClient, db_session: Session
) -> None:
    source = await _source(client)
    project = Project(owner_id=1, name="Summer")
    db_session.add(project)
    db_session.flush()
    db_session.add(ProjectPattern(project_id=project.id, pattern_id=source, size="10"))
    db_session.commit()
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={
            "mode": "parts",
            "keep_original": True,
            "ranges": [{"start": 1, "end": 2, "kind": "instructions"}],
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["original_replaced"] is False
    db_session.expire_all()
    original = db_session.get(Pattern, source)
    assert original is not None and original.deleted_at is None
    part_id = response.json()["outputs"][0]["id"]
    filing = db_session.get(ProjectPattern, (project.id, part_id))
    assert filing is not None and filing.size == "10"
    library = await client.get("/api/v1/patterns")
    assert sorted(item["title"] for item in library.json()["items"]) == [
        "Wrap Dress",
        "Wrap Dress - Instructions",
    ]
