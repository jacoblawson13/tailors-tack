"""Turn photos (JPG, PNG, HEIC) into one PDF, one page per photo, in the order given.

No HTTP and no database here: plain streams in, PDF bytes out.

Memory matters on a small server, so photos are decoded one at a time. Each one is
written as a page and released before the next is opened.
"""

import io
import warnings
from collections.abc import Sequence
from typing import BinaryIO

import pi_heif
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.errors import ImageTooLargeError, NotAPdfError, UnreadableImageError

# Lets Pillow open HEIC/HEIF, the format iPhones save photos in. Decode only.
pi_heif.register_heif_opener()

# Pillow's names for the formats the product owner asked for.
ACCEPTED_FORMATS = frozenset({"JPEG", "PNG", "HEIF"})

# A 48 MP iPhone photo is about 48.8 million pixels; decoding one takes about 150 MB.
# Anything past this is refused so one upload cannot exhaust the server's memory.
MAX_PIXELS = 50_000_000

# Every page is US Letter wide (8.5 in = 612 pt) and as tall as the photo's shape needs,
# so a stack of photos reads as one long, even document with no borders.
PAGE_WIDTH_POINTS = 612.0
POINTS_PER_INCH = 72.0

# Photos are stored inside the PDF as JPEG. 90 keeps small pattern text crisp.
JPEG_QUALITY = 90


def is_accepted_image(stream: BinaryIO) -> bool:
    """True when the stream is a JPG, PNG or HEIC. Reads only the header; rewinds."""
    try:
        with _open(stream) as image:
            return image.format in ACCEPTED_FORMATS
    except (UnidentifiedImageError, OSError, ValueError):
        return False
    finally:
        stream.seek(0)


def images_to_pdf(photos: Sequence[tuple[str, BinaryIO]]) -> io.BytesIO:
    """One PDF page per (filename, stream), in order. Returns the PDF, rewound.

    Each photo is turned upright using its camera orientation, and transparency is
    placed on white, since a PDF page is white paper.
    """
    pdf = io.BytesIO()
    for index, (name, stream) in enumerate(photos):
        page = _page_image(name, stream)
        # Same width for every page; the height follows the photo's shape.
        dpi = page.width * POINTS_PER_INCH / PAGE_WIDTH_POINTS
        page.save(pdf, "PDF", append=index > 0, resolution=dpi, quality=JPEG_QUALITY)
        page.close()
    pdf.seek(0)
    return pdf


def _open(stream: BinaryIO) -> Image.Image:
    stream.seek(0)
    with warnings.catch_warnings():
        # Pillow warns about very large images; this module enforces its own limit.
        warnings.simplefilter("ignore", Image.DecompressionBombWarning)
        return Image.open(stream)


def _page_image(name: str, stream: BinaryIO) -> Image.Image:
    """Decode one photo into an upright RGB image ready to become a page."""
    try:
        image = _open(stream)
    except Image.DecompressionBombError:
        raise ImageTooLargeError(_too_large(name)) from None
    except (UnidentifiedImageError, OSError, ValueError):
        raise NotAPdfError(
            f"{name} is not a PDF or a photo. Choose a PDF, JPG, PNG or HEIC file."
        ) from None
    with image:
        if image.format not in ACCEPTED_FORMATS:
            raise NotAPdfError(
                f"{name} is not a PDF or a photo. Choose a PDF, JPG, PNG or HEIC file."
            )
        if image.width * image.height > MAX_PIXELS:
            raise ImageTooLargeError(_too_large(name))
        try:
            upright = ImageOps.exif_transpose(image)
            return _on_white(upright)
        except (OSError, ValueError, SyntaxError):
            # The header looked fine but the picture itself is damaged or cut off.
            raise UnreadableImageError(
                f"{name} could not be read. It may be damaged; try saving it again."
            ) from None


def _on_white(image: Image.Image) -> Image.Image:
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        page = Image.new("RGB", rgba.size, "white")
        page.paste(rgba, mask=rgba.getchannel("A"))
        return page
    return image.convert("RGB")


def _too_large(name: str) -> str:
    megapixels = MAX_PIXELS // 1_000_000
    return f"{name} is over {megapixels} megapixels. Choose a smaller photo."
