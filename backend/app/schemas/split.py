"""Typed requests and results for non-destructive PDF page extraction."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator


class PageRange(BaseModel):
    start: int = Field(ge=1)
    end: int = Field(ge=1)


class SplitRequest(BaseModel):
    mode: Literal["keep", "replace"]
    split_after: list[int] | None = None
    ranges: list[PageRange] | None = None

    @model_validator(mode="after")
    def one_method(self) -> "SplitRequest":
        if (self.split_after is None) == (self.ranges is None):
            raise ValueError("Choose either split points or page ranges, not both.")
        if self.ranges is not None and not self.ranges:
            raise ValueError("Add at least one page range.")
        if self.split_after is not None and not self.split_after:
            raise ValueError("Add at least one split point.")
        return self


class SplitOutput(BaseModel):
    id: int
    title: str
    start: int
    end: int


class SplitResult(BaseModel):
    outputs: list[SplitOutput]
    original_replaced: bool
