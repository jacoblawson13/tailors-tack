import io

import pytest
from PIL import Image

from app.core.errors import ImageTooLargeError, NotAPdfError, UnreadableImageError
from app.services import image_to_pdf
from app.services.image_to_pdf import images_to_pdf, is_accepted_image
from tests.conftest import HEIC_PHOTO, MINIMAL_PDF, pdf_pages, photo

RED = (254, 0, 0)


def _near(actual: tuple[int, ...], expected: tuple[int, ...]) -> bool:
    """JPEG compression shifts colours slightly."""
    return all(abs(a - e) <= 12 for a, e in zip(actual, expected, strict=True))


def _convert(*files: bytes) -> list[tuple[float, float, Image.Image]]:
    pdf = images_to_pdf([(f"photo{i}", io.BytesIO(data)) for i, data in enumerate(files)])
    data = pdf.read()
    assert data.startswith(b"%PDF-")
    return pdf_pages(data)


# --- What counts as a photo ------------------------------------------------------


@pytest.mark.parametrize(
    "data",
    [photo(image_format="JPEG"), photo(image_format="PNG"), HEIC_PHOTO],
    ids=["jpg", "png", "heic"],
)
def test_jpg_png_and_heic_are_accepted(data: bytes) -> None:
    stream = io.BytesIO(data)

    assert is_accepted_image(stream) is True
    assert stream.tell() == 0


@pytest.mark.parametrize(
    "data",
    [photo(image_format="GIF"), photo(image_format="BMP"), b"hello", MINIMAL_PDF],
    ids=["gif", "bmp", "text", "pdf"],
)
def test_other_files_are_not_accepted_as_photos(data: bytes) -> None:
    assert is_accepted_image(io.BytesIO(data)) is False


# --- Conversion -----------------------------------------------------------------


@pytest.mark.parametrize(
    "data",
    [photo(400, 300, "JPEG"), photo(400, 300, "PNG")],
    ids=["jpg", "png"],
)
def test_one_photo_becomes_a_one_page_pdf_letter_wide_in_its_shape(data: bytes) -> None:
    [(width, height, picture)] = _convert(data)

    assert width == pytest.approx(612)
    assert height == pytest.approx(612 * 300 / 400)
    assert picture.size == (400, 300)
    assert _near(picture.getpixel((5, 5)), RED)


def test_heic_photo_keeps_its_picture() -> None:
    [(_, _, picture)] = _convert(HEIC_PHOTO)

    assert picture.size == (64, 48)
    assert _near(picture.getpixel((4, 24)), RED)
    assert _near(picture.getpixel((60, 24)), (0, 0, 254))


def test_several_photos_become_pages_in_the_order_given() -> None:
    pages = _convert(
        photo(40, 30, colour="red"), photo(30, 60, colour="blue"), photo(50, 50, colour="lime")
    )

    assert [picture.size for _, _, picture in pages] == [(40, 30), (30, 60), (50, 50)]
    assert [width for width, _, _ in pages] == pytest.approx([612, 612, 612])
    assert [height for _, height, _ in pages] == pytest.approx([459, 1224, 612])
    colours = [picture.getpixel((3, 3)) for _, _, picture in pages]
    assert _near(colours[0], RED)
    assert _near(colours[1], (0, 0, 254))
    assert _near(colours[2], (0, 254, 0))


def test_a_sideways_camera_photo_is_turned_upright() -> None:
    # Stored 40 x 20, left half red. Orientation 6 tells viewers to turn it a quarter
    # clockwise, so upright it is 20 x 40 with red on top.
    sideways = Image.new("RGB", (40, 20), "blue")
    sideways.paste((255, 0, 0), (0, 0, 20, 20))
    exif = Image.Exif()
    exif[0x0112] = 6
    out = io.BytesIO()
    sideways.save(out, "JPEG", exif=exif.tobytes())

    [(width, height, picture)] = _convert(out.getvalue())

    assert picture.size == (20, 40)
    assert height > width
    assert _near(picture.getpixel((10, 5)), RED)
    assert _near(picture.getpixel((10, 35)), (0, 0, 254))


def test_a_transparent_png_is_placed_on_white() -> None:
    clear = Image.new("RGBA", (20, 20), (255, 0, 0, 0))
    out = io.BytesIO()
    clear.save(out, "PNG")

    [(_, _, picture)] = _convert(out.getvalue())

    assert _near(picture.getpixel((10, 10)), (255, 255, 255))


# --- Refusals -------------------------------------------------------------------


def test_a_gif_is_refused_by_name() -> None:
    with pytest.raises(NotAPdfError) as refused:
        images_to_pdf([("party.gif", io.BytesIO(photo(image_format="GIF")))])

    assert refused.value.code == "not_a_pdf"
    assert refused.value.detail.startswith("party.gif is not a PDF or a photo.")


def test_a_photo_over_the_pixel_limit_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(image_to_pdf, "MAX_PIXELS", 40 * 30 - 1)

    with pytest.raises(ImageTooLargeError) as refused:
        images_to_pdf([("big.png", io.BytesIO(photo(40, 30)))])

    assert refused.value.code == "image_too_large"


def test_a_photo_at_the_pixel_limit_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(image_to_pdf, "MAX_PIXELS", 40 * 30)

    assert len(_convert(photo(40, 30))) == 1


def test_a_photo_pillow_calls_a_decompression_bomb_is_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Pillow itself refuses images over twice its own limit before decoding them.
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)

    with pytest.raises(ImageTooLargeError):
        images_to_pdf([("bomb.png", io.BytesIO(photo(40, 30)))])


def test_a_cut_off_photo_is_refused_as_unreadable() -> None:
    whole = photo(200, 200, "JPEG")

    with pytest.raises(UnreadableImageError) as refused:
        images_to_pdf([("half.jpg", io.BytesIO(whole[: len(whole) // 2]))])

    assert refused.value.code == "unreadable_image"
    assert refused.value.detail.startswith("half.jpg could not be read.")


def test_a_file_that_is_not_a_picture_at_all_is_refused_by_name() -> None:
    with pytest.raises(NotAPdfError) as refused:
        images_to_pdf([("notes.txt", io.BytesIO(b"hello"))])

    assert refused.value.detail.startswith("notes.txt is not a PDF or a photo.")
