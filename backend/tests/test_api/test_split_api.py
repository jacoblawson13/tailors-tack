"""The splitter preserves independent work and never destroys the original on failure."""

import io
from pathlib import Path

import httpx
import pytest
from pypdf import PdfReader, PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.clip import Clip
from app.models.note import Note
from app.models.pattern import Pattern
from app.models.project import Project, ProjectMaterial, ProjectPattern
from app.models.stroke import Stroke
from app.models.whiteboard import Whiteboard, WhiteboardItem
from tests.conftest import sign_up, stored_files, upload


def sample_pdf(pages: int = 5) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=612, height=792)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


@pytest.mark.anyio
async def test_split_keep_copies_page_work_but_not_projects(
    client: httpx.AsyncClient, db_session: Session, storage_dir: Path
) -> None:
    await sign_up(client)
    response = await upload(client, title="Pattern Original", content=sample_pdf())
    assert response.status_code == 201
    source = response.json()["id"]
    project = Project(owner_id=1, name="Dress")
    db_session.add(project)
    db_session.flush()
    filing = ProjectPattern(
        project_id=project.id, pattern_id=source, active=True, size="M", material_notes="Wash"
    )
    filing.materials.append(ProjectMaterial(name="Cotton", quantity="2", unit="yd", position=0))
    db_session.add(filing)
    db_session.add(Note(pattern_id=source, page_number=3, body="Important", project_id=project.id))
    db_session.add(
        Stroke(
            pattern_id=source,
            page_number=3,
            points=[[0.2, 0.5]],
            color="#abcdef",
            width=0.01,
        )
    )
    clip = Clip(
        pattern_id=source,
        page_number=3,
        x=0.1,
        y=0.1,
        width=0.3,
        height=0.3,
        title="Sleeve",
        description="Cut twice",
        tags=["cut"],
        strokes_snapshot=[{"points": [[0.2, 0.5]], "color": "#abcdef", "width": 0.01}],
    )
    db_session.add(clip)
    db_session.flush()
    board = db_session.scalar(select(Whiteboard).where(Whiteboard.pattern_id == source))
    assert board is not None
    db_session.add(WhiteboardItem(whiteboard_id=board.id, clip_id=clip.id, x=10, y=20, width=150))
    db_session.commit()

    result = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "keep", "ranges": [{"start": 2, "end": 4}]},
    )
    assert result.status_code == 201, result.text
    new_id = result.json()["outputs"][0]["id"]
    assert result.json()["original_replaced"] is False
    assert db_session.get(Pattern, source).deleted_at is None
    assert db_session.get(ProjectPattern, (project.id, new_id)) is None
    note = db_session.scalar(select(Note).where(Note.pattern_id == new_id))
    stroke = db_session.scalar(select(Stroke).where(Stroke.pattern_id == new_id))
    new_clip = db_session.scalar(select(Clip).where(Clip.pattern_id == new_id))
    assert note is not None and note.page_number == 2 and note.body == "Important"
    assert stroke is not None and stroke.page_number == 2
    assert new_clip is not None and new_clip.page_number == 2
    assert new_clip.description == "Cut twice" and new_clip.tags == ["cut"]
    new_board = db_session.scalar(select(Whiteboard).where(Whiteboard.pattern_id == new_id))
    assert new_board is not None
    item = db_session.scalar(
        select(WhiteboardItem).where(WhiteboardItem.whiteboard_id == new_board.id)
    )
    assert item is not None and item.clip_id == new_clip.id and item.width == 150
    new_file_key = db_session.get(Pattern, new_id).file_key
    pdf_file = next(path for path in stored_files(storage_dir) if new_file_key in str(path))
    assert len(PdfReader(str(pdf_file)).pages) == 3


@pytest.mark.anyio
async def test_replace_requires_full_coverage_and_copies_project_materials(
    client: httpx.AsyncClient, db_session: Session
) -> None:
    await sign_up(client)
    source = (await upload(client, title="Jacket", content=sample_pdf(4))).json()["id"]
    project = Project(owner_id=1, name="Coat")
    db_session.add(project)
    db_session.flush()
    filed = ProjectPattern(
        project_id=project.id,
        pattern_id=source,
        size="XL",
        active=False,
        material_notes="Prewash",
    )
    filed.materials.append(ProjectMaterial(name="Wool", quantity="3", unit="yards", position=0))
    db_session.add(filed)
    db_session.commit()
    for invalid in [
        [{"start": 1, "end": 2}, {"start": 4, "end": 4}],
        [{"start": 1, "end": 3}, {"start": 3, "end": 4}],
    ]:
        response = await client.post(
            f"/api/v1/patterns/{source}/split",
            json={"mode": "replace", "ranges": invalid},
        )
        assert response.status_code == 422
        assert db_session.get(Pattern, source).deleted_at is None
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "replace", "split_after": [2]},
    )
    assert response.status_code == 201, response.text
    outputs = response.json()["outputs"]
    assert len(outputs) == 2
    db_session.expire_all()
    assert db_session.get(Pattern, source).deleted_at is not None
    for output in outputs:
        association = db_session.get(ProjectPattern, (project.id, output["id"]))
        assert association is not None
        assert association.active is False and association.size == "XL"
        assert association.material_notes == "Prewash"
        assert [(m.name, m.quantity, m.unit) for m in association.materials] == [
            ("Wool", "3", "yards")
        ]
    db_session.get(ProjectPattern, (project.id, outputs[0]["id"])).materials[0].name = "Silk"
    db_session.commit()
    second_filing = db_session.get(ProjectPattern, (project.id, outputs[1]["id"]))
    assert second_filing.materials[0].name == "Wool"


@pytest.mark.anyio
async def test_split_rejects_unauthorized_bad_ranges_and_duplicate_names(
    client: httpx.AsyncClient,
) -> None:
    await sign_up(client)
    source = (await upload(client, title="Shirt", content=sample_pdf(4))).json()["id"]
    endpoint = f"/api/v1/patterns/{source}/split"
    assert (
        await client.post(endpoint, json={"mode": "keep", "split_after": [0]})
    ).status_code == 422
    assert (
        await client.post(endpoint, json={"mode": "keep", "split_after": [2, 2]})
    ).status_code == 422
    assert (
        await client.post(endpoint, json={"mode": "keep", "ranges": [{"start": 2, "end": 5}]})
    ).status_code == 422
    assert (
        await client.post(
            endpoint,
            json={
                "mode": "keep",
                "ranges": [{"start": 1, "end": 2}, {"start": 1, "end": 2}],
            },
        )
    ).status_code == 422
    response = await client.post(endpoint, json={"mode": "keep", "split_after": [2]})
    assert response.status_code == 201
    assert (
        await client.post(endpoint, json={"mode": "keep", "split_after": [2]})
    ).status_code == 409
    client.cookies.clear()
    assert (
        await client.post(endpoint, json={"mode": "keep", "split_after": [2]})
    ).status_code == 401
    await sign_up(client, username="other", email="other@example.com")
    assert (
        await client.post(endpoint, json={"mode": "keep", "split_after": [2]})
    ).status_code == 404


@pytest.mark.anyio
async def test_failed_metadata_commit_keeps_original_and_cleans_new_files(
    client: httpx.AsyncClient,
    db_session: Session,
    storage_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Even after PDF bytes have been written, a database failure cannot replace the source."""
    from app.models.user import User
    from app.repositories.file_store import LocalFileStore
    from app.schemas.split import SplitRequest
    from app.services.pdf_split_service import PdfSplitService

    await sign_up(client)
    source = (await upload(client, title="Safe Pattern", content=sample_pdf(4))).json()["id"]
    owner = db_session.get(User, 1)
    assert owner is not None
    before = stored_files(storage_dir)
    service = PdfSplitService(db_session, LocalFileStore(storage_dir), 100 * 1024 * 1024)

    def fail_commit() -> None:
        raise RuntimeError("simulated database commit failure")

    monkeypatch.setattr(db_session, "commit", fail_commit)
    with pytest.raises(RuntimeError, match="simulated database"):
        service.split(owner, source, SplitRequest(mode="replace", split_after=[2]))
    db_session.expire_all()
    assert db_session.get(Pattern, source).deleted_at is None
    assert db_session.scalars(select(Pattern).where(Pattern.id != source)).all() == []
    assert sorted(stored_files(storage_dir)) == sorted(before)


@pytest.mark.anyio
async def test_keep_overlapping_ranges_independently_copies_notes(
    client: httpx.AsyncClient, db_session: Session
) -> None:
    await sign_up(client)
    source = (await upload(client, title="Overlap", content=sample_pdf(4))).json()["id"]
    db_session.add(Note(pattern_id=source, page_number=2, body="Original note"))
    db_session.commit()
    response = await client.post(
        f"/api/v1/patterns/{source}/split",
        json={"mode": "keep", "ranges": [{"start": 1, "end": 2}, {"start": 2, "end": 4}]},
    )
    assert response.status_code == 201, response.text
    outputs = response.json()["outputs"]
    first = db_session.scalar(select(Note).where(Note.pattern_id == outputs[0]["id"]))
    second = db_session.scalar(select(Note).where(Note.pattern_id == outputs[1]["id"]))
    assert first is not None and second is not None
    assert first.id != second.id and first.page_number == 2 and second.page_number == 1
    first.body = "Edited copy"
    db_session.commit()
    db_session.refresh(second)
    assert second.body == "Original note"
