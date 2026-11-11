"""Turn every error into the standard {"code", "detail"} envelope."""

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.errors import (
    AuthenticationError,
    BusinessRuleError,
    DomainError,
    InvalidContentError,
    NotFoundError,
    TooLargeError,
)
from app.repositories.file_store import FileStoreUnavailableError

logger = logging.getLogger(__name__)

_DOMAIN_STATUS: dict[type[DomainError], int] = {
    NotFoundError: status.HTTP_404_NOT_FOUND,
    BusinessRuleError: status.HTTP_409_CONFLICT,
    AuthenticationError: status.HTTP_401_UNAUTHORIZED,
    InvalidContentError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    TooLargeError: status.HTTP_413_CONTENT_TOO_LARGE,
}

_HTTP_CODES: dict[int, str] = {
    404: "not_found",
    405: "method_not_allowed",
    401: "not_authenticated",
    403: "forbidden",
    413: "payload_too_large",
}


def _envelope(status_code: int, code: str, detail: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"code": code, "detail": detail})


async def _domain_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, DomainError)  # noqa: S101 -- registered only for DomainError
    status_code = next(
        (code for cls, code in _DOMAIN_STATUS.items() if isinstance(exc, cls)),
        status.HTTP_409_CONFLICT,
    )
    return _envelope(status_code, exc.code, exc.detail)


async def _validation_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    first = exc.errors()[0] if exc.errors() else {}
    location = ".".join(str(part) for part in first.get("loc", ()))
    message = first.get("msg", "Request failed validation.")
    detail = f"{location}: {message}" if location else str(message)
    return _envelope(status.HTTP_422_UNPROCESSABLE_CONTENT, "validation_error", detail)


async def _http_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)  # noqa: S101
    code = _HTTP_CODES.get(exc.status_code, "http_error")
    return _envelope(exc.status_code, code, str(exc.detail))


async def _file_store_unavailable(_request: Request, exc: Exception) -> JSONResponse:
    # The storage host's own message can name buckets and paths: log it, don't show it.
    logger.error("File storage request failed: %s", exc)
    return _envelope(
        status.HTTP_503_SERVICE_UNAVAILABLE,
        "file_storage_unavailable",
        "The file could not be saved or opened right now. Try again in a minute.",
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _domain_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)
    app.add_exception_handler(FileStoreUnavailableError, _file_store_unavailable)
