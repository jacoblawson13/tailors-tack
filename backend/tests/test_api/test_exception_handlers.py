"""The exception handlers are shared plumbing that later features rely on.

No real endpoint raises domain errors yet, so these tests mount a tiny app
with routes that raise each error type and check the envelope and status.
"""

import httpx
import pytest
from fastapi import FastAPI

from app.api.v1.exception_handlers import register_exception_handlers
from app.core.errors import BusinessRuleError, NotFoundError

pytestmark = pytest.mark.anyio


def _app() -> FastAPI:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/missing")
    def missing() -> None:
        raise NotFoundError("Pattern 7 does not exist.")

    @app.get("/refused")
    def refused() -> None:
        raise BusinessRuleError("A pattern with this title already exists.")

    @app.get("/typed/{item_id}")
    def typed(item_id: int) -> dict[str, int]:
        return {"item_id": item_id}

    return app


async def _get(path: str) -> httpx.Response:
    transport = httpx.ASGITransport(app=_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path)


async def test_not_found_error_maps_to_404_envelope() -> None:
    response = await _get("/missing")

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "detail": "Pattern 7 does not exist."}


async def test_business_rule_error_maps_to_409_envelope() -> None:
    response = await _get("/refused")

    assert response.status_code == 409
    assert response.json() == {
        "code": "business_rule_violation",
        "detail": "A pattern with this title already exists.",
    }


async def test_schema_validation_failure_maps_to_422_envelope() -> None:
    response = await _get("/typed/not-a-number")

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error"
    assert body["detail"].startswith("path.item_id:")
