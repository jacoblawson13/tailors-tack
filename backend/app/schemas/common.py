"""Shapes shared by every feature: the error envelope and the list envelope."""

from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    code: str = Field(examples=["not_found"])
    detail: str = Field(examples=["Pattern 42 does not exist."])


class Page[ItemT](BaseModel):
    """Standard list envelope returned by every list endpoint."""

    items: list[ItemT]
    total: int
    page: int
    page_size: int
