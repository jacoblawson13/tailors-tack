"""Typed requests and results for non-destructive PDF page extraction."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.models.pattern import PatternKind
from app.schemas.pattern import KindName


class PageRange(BaseModel):
    start: int = Field(ge=1)
    end: int = Field(ge=1)
    # Only in "parts" mode: what this part is, which also names it.
    kind: PatternKind | None = None
    kind_name: KindName = None


class SplitRequest(BaseModel):
    # "parts" is the upload form's split: each range is a typed part named
    # "<title> - <type>", filed in the whole file's projects.
    mode: Literal["keep", "replace", "parts"]
    split_after: list[int] | None = None
    ranges: list[PageRange] | None = None
    # "parts" only: keep the whole file too, or send it to Recently Deleted.
    keep_original: bool = True

    @model_validator(mode="after")
    def one_method(self) -> "SplitRequest":
        if (self.split_after is None) == (self.ranges is None):
            raise ValueError("Choose either split points or page ranges, not both.")
        if self.ranges is not None and not self.ranges:
            raise ValueError("Add at least one page range.")
        if self.split_after is not None and not self.split_after:
            raise ValueError("Add at least one split point.")
        if self.mode == "parts" and (
            self.ranges is None or any(r.kind is None for r in self.ranges)
        ):
            raise ValueError("Give every part a type and its pages.")
        return self


class SplitOutput(BaseModel):
    id: int
    title: str
    start: int
    end: int


class SplitResult(BaseModel):
    outputs: list[SplitOutput]
    original_replaced: bool
