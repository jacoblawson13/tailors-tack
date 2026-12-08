"""Shared fixtures.

Each test gets a fresh in-memory SQLite database. StaticPool keeps one
connection open so every session in the test sees the same database.

Set TEST_DATABASE_URL to a PostgreSQL URL to run the same suite against
PostgreSQL instead (CI does both). Every table is dropped after each test.
"""

import io
import os
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image, PdfParser
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.dependencies import get_password_hasher
from app.core.config import Settings, get_settings
from app.core.database import Base, build_engine, get_db
from app.core.security import PasswordHasher
from app.main import create_app
from app.services.auth_service import AuthService

VALID_PASSWORD = "knit2purl2!"

# The smallest bytes our checks accept as a PDF. Tests do not need a renderable file.
MINIMAL_PDF = b"%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n"


# A real iPhone-format photo, 64 x 48: left half red, right half blue.
HEIC_PHOTO = (Path(__file__).parent / "fixtures" / "photo.heic").read_bytes()


def photo(
    width: int = 40, height: int = 30, image_format: str = "PNG", colour: str = "red", **save: Any
) -> bytes:
    """A small solid-colour photo in the given format."""
    out = io.BytesIO()
    Image.new("RGB", (width, height), colour).save(out, image_format, **save)
    return out.getvalue()


def pdf_pages(pdf: bytes) -> list[tuple[float, float, Image.Image]]:
    """Each page of a PDF made from photos: its width and height in points, and its picture."""
    parser = PdfParser.PdfParser(buf=pdf)
    pages = []
    for ref in parser.pages:
        page = parser.read_indirect(ref)
        _, _, width, height = page.MediaBox
        picture = parser.read_indirect(page.Resources.XObject.image)
        pages.append((float(width), float(height), Image.open(io.BytesIO(picture.buf))))
    return pages


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def engine() -> Iterator[Engine]:
    database_url = os.environ.get("TEST_DATABASE_URL")
    if database_url:
        test_engine = build_engine(database_url)
    else:
        test_engine = build_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(test_engine)
    yield test_engine
    if database_url:
        Base.metadata.drop_all(test_engine)
    test_engine.dispose()


@pytest.fixture
def session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@pytest.fixture
def db_session(session_factory: sessionmaker[Session]) -> Iterator[Session]:
    with session_factory() as session:
        yield session


@pytest.fixture
def hasher() -> PasswordHasher:
    """Real Argon2id, with tiny cost settings so the suite stays fast."""
    return PasswordHash((Argon2Hasher(time_cost=1, memory_cost=1024, parallelism=1),))


@pytest.fixture
def auth_service(db_session: Session, hasher: PasswordHasher) -> AuthService:
    return AuthService(db_session, hasher)


@pytest.fixture
def storage_dir(tmp_path: Path) -> Path:
    return tmp_path / "pdfs"


@pytest.fixture
def settings(storage_dir: Path) -> Settings:
    # The test client talks plain HTTP, so Secure cookies would never be sent back.
    return Settings(
        database_url="sqlite://",
        environment="test",
        session_cookie_secure=False,
        storage_dir=str(storage_dir),
    )


def stored_files(storage_dir: Path) -> list[Path]:
    """Every file in the store, including leftovers like *.partial."""
    return [p for p in storage_dir.rglob("*") if p.is_file()] if storage_dir.exists() else []


@pytest.fixture
def app(
    session_factory: sessionmaker[Session], hasher: PasswordHasher, settings: Settings
) -> FastAPI:
    """The real app, wired to the test database, fast hasher, and temp storage."""
    application = create_app()

    def override_get_db() -> Iterator[Session]:
        with session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = override_get_db
    application.dependency_overrides[get_password_hasher] = lambda: hasher
    application.dependency_overrides[get_settings] = lambda: settings
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test.local") as c:
        yield c


async def sign_up(
    client: httpx.AsyncClient,
    username: str = "sarah_sews",
    email: str = "sarah@example.com",
    password: str = VALID_PASSWORD,
) -> httpx.Response:
    return await client.post(
        "/api/v1/users", json={"username": username, "email": email, "password": password}
    )


def body(response: httpx.Response) -> Any:
    return response.json()


async def upload(
    client: httpx.AsyncClient,
    title: str | None = "Sarah Wide Sleeve Sweater",
    designer: str | None = None,
    designer_tags: list[str] | None = None,
    content: bytes = MINIMAL_PDF,
    filename: str = "sarah.pdf",
    kind: str | None = None,
    kind_name: str | None = None,
    group_id: int | None = None,
    new_group_name: str | None = None,
) -> httpx.Response:
    data: dict[str, str | list[str]] = {}
    if group_id is not None:
        data["group_id"] = str(group_id)
    if new_group_name is not None:
        data["new_group_name"] = new_group_name
    if kind is not None:
        data["kind"] = kind
    if kind_name is not None:
        data["kind_name"] = kind_name
    if title is not None:
        data["title"] = title
    if designer is not None:
        data["designer"] = designer
    if designer_tags:
        data["designer_tags"] = designer_tags
    return await client.post(
        "/api/v1/patterns",
        data=data,
        files={"file": (filename, content, "application/pdf")},
    )
