"""A print copy of a file with her drawings on its pages.

Drawings are a layer saved apart from the PDF, so the browser's own viewer never
sees them. When she asks to print with drawings, this builds a fresh copy of the
PDF with each line drawn onto its page as a vector line: it stays sharp, and the
page keeps its exact size, which matters for pattern pieces printed at 100%.

The saved file is never changed. Notes are left out on purpose (backlog: notes
need not print). No HTTP here.
"""

from __future__ import annotations

import io
import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from typing import Protocol

from pypdf import PageObject, PdfReader, PdfWriter
from pypdf.errors import DependencyError, PdfReadError
from pypdf.generic import ContentStream, RectangleObject
from sqlalchemy.orm import Session

from app.core.errors import DrawingsNotPrintableError, PatternNotFoundError
from app.models.pattern import Pattern
from app.models.user import User
from app.repositories.file_store import FileStore
from app.repositories.pattern_repository import PatternRepository
from app.repositories.stroke_repository import StrokeRepository

# A Bézier curve this far from each corner of its square traces a quarter circle
# to within 0.03%. Four of them draw a dot.
_KAPPA = 4 * (math.sqrt(2) - 1) / 3


_LOCKED = (
    "This file is locked, so your drawings couldn't be added to it. "
    "Print it without drawings instead."
)


class Line(Protocol):
    """What printing needs from a saved line. A `Stroke` row fits."""

    page_number: int
    points: list[list[float]]
    color: str
    width: float


class _PageSpace:
    """Turns a point saved by the app into a point in the PDF page's own units.

    The app saves each point as a fraction of the page as the viewer shows it:
    from the top-left corner, after the PDF's own rotation, inside its crop box.
    PDF drawing starts from the bottom-left of the unrotated page, so the
    rotation is undone here.
    """

    def __init__(self, page: PageObject) -> None:
        # The viewer (PDF.js) shows the part of the page inside both boxes.
        crop, media = page.cropbox, page.mediabox
        self.left = max(float(crop.left), float(media.left))
        self.bottom = max(float(crop.bottom), float(media.bottom))
        self.right = min(float(crop.right), float(media.right))
        self.top = min(float(crop.top), float(media.top))
        rotation = int(page.rotation) % 360
        # The viewer ignores a rotation that is not a quarter turn, so this does too.
        self.rotation = rotation if rotation % 90 == 0 else 0
        upright = self.rotation in (0, 180)
        box_width, box_height = self.right - self.left, self.top - self.bottom
        # The page's size as she saw it while drawing.
        self.width = box_width if upright else box_height
        self.height = box_height if upright else box_width

    def point(self, fx: float, fy: float) -> tuple[float, float]:
        across, down = fx * self.width, fy * self.height
        match self.rotation:
            case 90:
                return self.left + down, self.bottom + across
            case 180:
                return self.right - across, self.bottom + down
            case 270:
                return self.right - down, self.top - across
            case _:
                return self.left + across, self.top - down


def _number(value: float) -> str:
    # Thousandths of a point are far finer than any printer can show.
    return f"{value:.3f}".rstrip("0").rstrip(".") or "0"


def _rgb(color: str) -> str:
    """'#rrggbb' as the three 0-to-1 numbers PDF colour operators take."""
    return " ".join(_number(int(color[i : i + 2], 16) / 255) for i in (1, 3, 5))


def _line_operators(line: Line, space: _PageSpace) -> str:
    thickness = line.width * space.width
    points = [space.point(x, y) for x, y in line.points]
    if not points:
        return ""
    if len(points) == 1:
        # A tap is a dot as wide as the pen, the same as on screen.
        return _dot(points[0], thickness / 2, _rgb(line.color))
    first, *rest = points
    path = [f"{_number(first[0])} {_number(first[1])} m"]
    path += [f"{_number(x)} {_number(y)} l" for x, y in rest]
    # Round ends and corners, like the SVG lines on screen.
    return f"{_rgb(line.color)} RG {_number(thickness)} w 1 J 1 j\n" + "\n".join(path) + "\nS\n"


def _dot(centre: tuple[float, float], radius: float, rgb: str) -> str:
    x, y = centre
    k = radius * _KAPPA
    n = _number
    return (
        f"{rgb} rg\n"
        f"{n(x + radius)} {n(y)} m\n"
        f"{n(x + radius)} {n(y + k)} {n(x + k)} {n(y + radius)} {n(x)} {n(y + radius)} c\n"
        f"{n(x - k)} {n(y + radius)} {n(x - radius)} {n(y + k)} {n(x - radius)} {n(y)} c\n"
        f"{n(x - radius)} {n(y - k)} {n(x - k)} {n(y - radius)} {n(x)} {n(y - radius)} c\n"
        f"{n(x + k)} {n(y - radius)} {n(x + radius)} {n(y - k)} {n(x + radius)} {n(y)} c\n"
        "f\n"
    )


def _overlay(
    writer: PdfWriter, page: PageObject, lines: Iterable[Line], space: _PageSpace
) -> PageObject:
    """A see-through page holding only the lines, to lay over the real one."""
    overlay = PageObject.create_blank_page(width=1, height=1)
    # pypdf clips the overlay to its own box, so it must cover the whole page.
    overlay.mediabox = RectangleObject(page.mediabox)
    operators = "q\n" + "".join(_line_operators(line, space) for line in lines) + "Q\n"
    stream = ContentStream(None, writer)
    stream.set_data(operators.encode("ascii"))
    overlay.replace_contents(stream)
    return overlay


def stamp_drawings(pdf: bytes, lines: Sequence[Line]) -> bytes:
    """A copy of `pdf` with every line drawn on its page, in drawing order.

    Lines on a page the PDF does not have are skipped. Raises
    DrawingsNotPrintableError when the PDF cannot be opened for editing.
    """
    by_page: dict[int, list[Line]] = defaultdict(list)
    for line in lines:
        by_page[line.page_number].append(line)
    try:
        reader = PdfReader(io.BytesIO(pdf))
        # A shop's PDF is often locked against editing but opens without a password.
        if reader.is_encrypted and not reader.decrypt(""):
            raise DrawingsNotPrintableError(_LOCKED)
        writer = PdfWriter(clone_from=reader)
        for page_number, page_lines in sorted(by_page.items()):
            if not 1 <= page_number <= len(writer.pages):
                continue
            page = writer.pages[page_number - 1]
            space = _PageSpace(page)
            page.merge_page(_overlay(writer, page, page_lines, space))
        out = io.BytesIO()
        writer.write(out)
    except DependencyError as exc:
        # Some locks use a cipher pypdf needs an extra package for.
        raise DrawingsNotPrintableError(_LOCKED) from exc
    except (PdfReadError, ValueError, OSError, KeyError) as exc:
        raise DrawingsNotPrintableError(
            "This file couldn't be combined with your drawings. Print it without drawings instead."
        ) from exc
    return out.getvalue()


class PrintService:
    def __init__(self, db: Session, store: FileStore) -> None:
        self._store = store
        self._patterns = PatternRepository(db)
        self._strokes = StrokeRepository(db)

    def with_drawings(self, owner: User, pattern_id: int) -> tuple[Pattern, bytes]:
        """Her file with her drawings on it, ready to print. Erased lines are left out."""
        pattern = self._patterns.get_for_owner(owner.id, pattern_id)
        if pattern is None:
            raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
        original = self._store.path(pattern.file_key).read_bytes()
        lines = self._strokes.list_for_pattern(owner.id, pattern_id)
        if not lines:
            # Nothing to add: the file as saved is already the print copy.
            return pattern, original
        return pattern, stamp_drawings(original, lines)
