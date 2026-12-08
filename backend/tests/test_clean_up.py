"""The daily Recently Deleted clean-up that the app starts with its lifespan."""

import io
import logging
from datetime import timedelta
from pathlib import Path

import anyio
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

import app.main as main
from app.core.config import Settings
from app.models.pattern import Pattern
from app.models.project import ProjectPhoto
from app.models.types import utc_now
from app.models.user import User
from app.repositories.file_store import LocalFileStore
from app.repositories.user_repository import UserRepository
from app.services.pattern_service import IncomingFile, PatternService
from app.services.project_photo_service import ProjectPhotoService
from app.services.project_service import ProjectService
from tests.conftest import MINIMAL_PDF, photo, stored_files

pytestmark = pytest.mark.anyio


async def test_clean_up_runs_at_once_then_again_and_survives_a_failure(
    caplog: pytest.LogCaptureFixture,
) -> None:
    calls = 0
    done = anyio.Event()

    def clean_up() -> int:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise OSError("disk unavailable")
        if calls == 3:
            done.set()
        return 1

    with caplog.at_level(logging.INFO, logger="app.main"):
        async with anyio.create_task_group() as tasks:
            tasks.start_soon(main.clean_up_repeatedly, clean_up, 0)
            with anyio.fail_after(5):
                await done.wait()
            tasks.cancel_scope.cancel()

    assert calls == 3
    assert "clean-up failed" in caplog.text
    assert "Removed 1 expired item(s)" in caplog.text


async def test_lifespan_starts_the_clean_up_and_stops_it_on_shutdown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ran = anyio.Event()

    def clean_up() -> int:
        ran.set()
        return 0

    monkeypatch.setattr(main, "remove_expired_patterns", clean_up)
    application = main.create_app()

    async with main.lifespan(application):
        with anyio.fail_after(5):
            await ran.wait()
    # Leaving the block cancelled the loop; nothing is left running to warn about.


def test_remove_expired_patterns_uses_the_apps_database_and_store(
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
    settings: Settings,
    storage_dir: Path,
) -> None:
    with session_factory() as db:
        owner = UserRepository(db).add(
            User(username="sarah", email="sarah@example.com", password_hash="x")
        )
        service = PatternService(db, LocalFileStore(storage_dir), max_upload_bytes=1024)
        pattern = service.upload(
            owner,
            title="Old",
            designer=None,
            files=[IncomingFile("p.pdf", io.BytesIO(MINIMAL_PDF))],
        )
        pattern.deleted_at = utc_now() - timedelta(days=31)
        db.commit()
    monkeypatch.setattr(main, "SessionLocal", session_factory)
    monkeypatch.setattr(main, "get_settings", lambda: settings)

    assert main.remove_expired_patterns() == 1

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Pattern)) == 0
    assert stored_files(storage_dir) == []


def test_the_clean_up_deletes_the_photos_of_expired_projects(
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
    settings: Settings,
    storage_dir: Path,
) -> None:
    with session_factory() as db:
        owner = UserRepository(db).add(
            User(username="sarah", email="sarah@example.com", password_hash="x")
        )
        photos = ProjectPhotoService(db, LocalFileStore(storage_dir))
        old = ProjectService(db).create(owner, name="Old")
        kept = ProjectService(db).create(owner, name="Kept")
        photos.add(owner, old.id, name="a.png", stream=io.BytesIO(photo()))
        photos.add(owner, kept.id, name="b.png", stream=io.BytesIO(photo()))
        old.deleted_at = utc_now() - timedelta(days=31)
        db.commit()
    monkeypatch.setattr(main, "SessionLocal", session_factory)
    monkeypatch.setattr(main, "get_settings", lambda: settings)

    assert main.remove_expired_patterns() == 1

    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ProjectPhoto)) == 1
    assert len(stored_files(storage_dir)) == 1
