"""Printing with drawings: her lines land where she drew them, and nothing else changes."""

import io
from dataclasses import dataclass
from pathlib import Path

import pytest
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, RectangleObject
from sqlalchemy.orm import Session

from app.core.errors import DrawingsNotPrintableError, PatternNotFoundError
from app.models.pattern import Pattern
from app.models.stroke import Stroke
from app.models.types import utc_now
from app.models.user import User
from app.repositories.file_store import LocalFileStore
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.print_service import PrintService, stamp_drawings


@dataclass
class Line:
    page_number: int
    points: list[list[float]]
    color: str = "#ff0000"
    width: float = 0.01


def _pdf(pages: int = 1, *, rotate: int = 0, crop: list[float] | None = None) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        page = writer.add_blank_page(width=600, height=800)
        if rotate:
            page.rotate(rotate)
        if crop:
            page.cropbox = RectangleObject(crop)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _drawn(pdf: bytes, page_number: int = 1) -> list[tuple[str, list[float]]]:
    """The path operators on a page, with their numbers: what a printer will draw."""
    reader = PdfReader(io.BytesIO(pdf))
    page = reader.pages[page_number - 1]
    contents = page.get_contents()
    if contents is None:
        return []
    stream = ContentStream(contents, reader)
    wanted = {b"m", b"l", b"c", b"w", b"RG", b"rg", b"S", b"f"}
    return [
        (op.decode(), [float(n) for n in operands])
        for operands, op in stream.operations
        if op in wanted
    ]


# --- Where a line lands -----------------------------------------------------


@pytest.mark.parametrize(
    ("rotate", "start", "end"),
    [
        # A line along the top of the page as she saw it, 10% to 40% across, 10% down.
        # Upright: the page is 600 x 800 and PDF counts up from the bottom.
        (0, [60, 720], [240, 720]),
        # Turned a quarter clockwise she saw an 800 x 600 page; its top edge is the
        # unrotated page's left edge, running bottom to top.
        (90, [60, 80], [60, 320]),
        (180, [540, 80], [360, 80]),
        (270, [540, 720], [540, 480]),
    ],
)
def test_a_line_lands_where_she_drew_it_on_a_rotated_page(
    rotate: int, start: list[float], end: list[float]
) -> None:
    pdf = stamp_drawings(_pdf(rotate=rotate), [Line(1, [[0.1, 0.1], [0.4, 0.1]])])

    ops = _drawn(pdf)
    assert ("m", start) in ops
    assert ("l", end) in ops


def test_a_line_lands_inside_the_crop_box_the_viewer_shows() -> None:
    # The viewer shows only x 100..400, y 200..600 of the page.
    pdf = stamp_drawings(_pdf(crop=[100, 200, 400, 600]), [Line(1, [[0, 0], [1, 1]])])

    ops = _drawn(pdf)
    assert ("m", [100, 600]) in ops
    assert ("l", [400, 200]) in ops


def test_colour_and_thickness_match_the_screen() -> None:
    # Thickness is a fraction of the page's width as she saw it: 2% of 600.
    pdf = stamp_drawings(_pdf(), [Line(1, [[0, 0], [1, 1]], color="#ff8000", width=0.02)])

    ops = _drawn(pdf)
    assert ("RG", [1.0, pytest.approx(0.502, abs=0.001), 0.0]) in ops
    assert ("w", [12.0]) in ops
    assert ("S", []) in ops


def test_a_tap_prints_as_a_filled_dot_as_wide_as_the_pen() -> None:
    pdf = stamp_drawings(_pdf(), [Line(1, [[0.5, 0.5]], color="#0000ff", width=0.02)])

    ops = _drawn(pdf)
    assert ("rg", [0.0, 0.0, 1.0]) in ops
    # The dot starts on its right edge: centre 300 plus a radius of 6.
    assert ("m", [306, 400]) in ops
    assert [name for name, _ in ops].count("c") == 4
    assert ("f", []) in ops


def test_lines_print_in_drawing_order_so_a_later_line_covers_an_earlier_one() -> None:
    pdf = stamp_drawings(
        _pdf(),
        [Line(1, [[0, 0], [1, 0]], color="#ff0000"), Line(1, [[0, 0], [0, 1]], color="#0000ff")],
    )

    colours = [numbers for name, numbers in _drawn(pdf) if name == "RG"]
    assert colours == [[1.0, 0.0, 0.0], [0.0, 0.0, 1.0]]


# --- What does not change ---------------------------------------------------


def test_only_pages_with_lines_change_and_every_page_keeps_its_size() -> None:
    original = _pdf(pages=3)

    pdf = stamp_drawings(original, [Line(2, [[0, 0], [1, 1]])])

    reader = PdfReader(io.BytesIO(pdf))
    assert len(reader.pages) == 3
    assert [(float(p.mediabox.width), float(p.mediabox.height)) for p in reader.pages] == [
        (600, 800)
    ] * 3
    assert _drawn(pdf, 1) == []
    assert _drawn(pdf, 2) != []
    assert _drawn(pdf, 3) == []


def test_the_pages_own_content_is_kept_under_the_lines() -> None:
    writer = PdfWriter()
    page = writer.add_blank_page(width=600, height=800)
    original_ops = ContentStream(None, writer)
    original_ops.set_data(b"0 0 0 rg 10 10 50 50 re f")
    page.replace_contents(original_ops)
    out = io.BytesIO()
    writer.write(out)

    pdf = stamp_drawings(out.getvalue(), [Line(1, [[0, 0], [1, 1]])])

    reader = PdfReader(io.BytesIO(pdf))
    contents = reader.pages[0].get_contents()
    assert contents is not None
    ops = [op for _, op in ContentStream(contents, reader).operations]
    # The page's own square is drawn first, then her line on top of it.
    assert ops.index(b"re") < ops.index(b"S")


def test_a_line_on_a_page_the_file_does_not_have_is_skipped() -> None:
    pdf = stamp_drawings(_pdf(pages=1), [Line(5, [[0, 0], [1, 1]])])

    assert len(PdfReader(io.BytesIO(pdf)).pages) == 1
    assert _drawn(pdf) == []


# --- Files that cannot take drawings ---------------------------------------


def test_a_file_locked_only_against_editing_still_gets_its_drawings() -> None:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(_pdf())))
    # No password to open it, the way shops often lock their PDFs. RC4 needs no
    # extra package to read.
    writer.encrypt(user_password="", owner_password="shop", algorithm="RC4-128")
    out = io.BytesIO()
    writer.write(out)

    pdf = stamp_drawings(out.getvalue(), [Line(1, [[0, 0], [1, 1]])])

    assert ("S", []) in _drawn(pdf)


@pytest.mark.parametrize("algorithm", ["AES-128", "AES-256"])
def test_a_file_with_the_newer_aes_lock_still_gets_its_drawings(algorithm: str) -> None:
    # Many bought patterns use AES; opening them needs the `cryptography` package.
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(_pdf())))
    writer.encrypt(user_password="", owner_password="shop", algorithm=algorithm)
    out = io.BytesIO()
    writer.write(out)

    pdf = stamp_drawings(out.getvalue(), [Line(1, [[0, 0], [1, 1]])])

    assert ("S", []) in _drawn(pdf)


def test_a_file_that_needs_a_password_is_refused() -> None:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(_pdf())))
    writer.encrypt(user_password="secret", algorithm="RC4-128")
    out = io.BytesIO()
    writer.write(out)

    with pytest.raises(DrawingsNotPrintableError) as caught:
        stamp_drawings(out.getvalue(), [Line(1, [[0, 0], [1, 1]])])
    assert caught.value.code == "drawings_not_printable"


def test_a_damaged_file_is_refused() -> None:
    with pytest.raises(DrawingsNotPrintableError) as caught:
        stamp_drawings(b"%PDF-1.7\nnot really a pdf", [Line(1, [[0, 0], [1, 1]])])
    assert caught.value.code == "drawings_not_printable"


# --- PrintService -------------------------------------------------------------


@pytest.fixture
def store(tmp_path: Path) -> LocalFileStore:
    return LocalFileStore(tmp_path / "files")


@pytest.fixture
def owner(db_session: Session) -> User:
    return UserRepository(db_session).add(
        User(username="sarah", email="sarah@example.com", password_hash="x")
    )


def _pattern(db: Session, store: LocalFileStore, owner: User, pdf: bytes) -> Pattern:
    key = store.save(io.BytesIO(pdf), max_bytes=10_000_000).key
    pattern = PatternRepository(db).add(
        Pattern(
            owner_id=owner.id,
            title="Chloe Dress",
            file_key=key,
            file_size_bytes=len(pdf),
            original_filename="chloe.pdf",
        )
    )
    db.commit()
    return pattern


def test_service_with_no_drawings_returns_the_file_exactly_as_saved(
    db_session: Session, store: LocalFileStore, owner: User
) -> None:
    original = _pdf()
    pattern = _pattern(db_session, store, owner, original)

    _, pdf = PrintService(db_session, store).with_drawings(owner, pattern.id)

    assert pdf == original


def test_service_prints_showing_lines_but_not_erased_ones_and_leaves_the_saved_file_alone(
    db_session: Session, store: LocalFileStore, owner: User
) -> None:
    original = _pdf()
    pattern = _pattern(db_session, store, owner, original)
    db_session.add_all(
        [
            Stroke(
                pattern_id=pattern.id,
                page_number=1,
                points=[[0, 0], [1, 0]],
                color="#ff0000",
                width=0.01,
            ),
            Stroke(
                pattern_id=pattern.id,
                page_number=1,
                points=[[0, 0], [0, 1]],
                color="#0000ff",
                width=0.01,
                is_deleted=True,
            ),
        ]
    )
    db_session.commit()

    _, pdf = PrintService(db_session, store).with_drawings(owner, pattern.id)

    colours = [numbers for name, numbers in _drawn(pdf) if name == "RG"]
    assert colours == [[1.0, 0.0, 0.0]]
    assert store.path(pattern.file_key).read_bytes() == original


def test_service_refuses_another_users_or_a_deleted_pattern(
    db_session: Session, store: LocalFileStore, owner: User
) -> None:
    pattern = _pattern(db_session, store, owner, _pdf())
    stranger = UserRepository(db_session).add(
        User(username="other", email="other@example.com", password_hash="x")
    )
    service = PrintService(db_session, store)

    with pytest.raises(PatternNotFoundError):
        service.with_drawings(stranger, pattern.id)
    pattern.deleted_at = utc_now()
    db_session.commit()
    with pytest.raises(PatternNotFoundError):
        service.with_drawings(owner, pattern.id)
