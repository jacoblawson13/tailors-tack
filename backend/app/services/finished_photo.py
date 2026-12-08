"""Turn a photo of a finished make (JPG, PNG or HEIC) into an upright JPEG.

No HTTP and no database here: a stream in, JPEG bytes out.

Every photo is stored as JPEG, whatever it came in as, so every browser can show
it (Chrome and Firefox cannot show HEIC). Big phone photos are scaled down so the
long side is at most MAX_EDGE pixels: plenty for a screen, and about a tenth of
the storage of a 48 MP original.
"""

import io
import warnings
from dataclasses import dataclass
from typing import BinaryIO

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.errors import ImageTooLargeError, NotAPhotoError, UnreadableImageError

# Importing image_to_pdf registers the HEIC opener and shares its accepted formats,
# pixel cap and transparency handling, so both photo paths behave the same.
from app.services.image_to_pdf import ACCEPTED_FORMATS, MAX_PIXELS, _on_white

MAX_EDGE = 2400
JPEG_QUALITY = 85


@dataclass(frozen=True)
class FinishedPhoto:
    jpeg: io.BytesIO
    width: int
    height: int


def to_finished_photo(name: str, stream: BinaryIO) -> FinishedPhoto:
    """Decode, turn upright, place transparency on white, scale down, save as JPEG."""
    not_a_photo = f"{name} is not a photo. Choose a JPG, PNG or HEIC file."
    stream.seek(0)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            image = Image.open(stream)
    except Image.DecompressionBombError:
        raise ImageTooLargeError(_too_large(name)) from None
    except (UnidentifiedImageError, OSError, ValueError):
        raise NotAPhotoError(not_a_photo) from None
    with image:
        if image.format not in ACCEPTED_FORMATS:
            raise NotAPhotoError(not_a_photo)
        if image.width * image.height > MAX_PIXELS:
            raise ImageTooLargeError(_too_large(name))
        try:
            picture = _on_white(ImageOps.exif_transpose(image))
        except (OSError, ValueError, SyntaxError):
            raise UnreadableImageError(
                f"{name} could not be read. It may be damaged; try saving it again."
            ) from None
    picture.thumbnail((MAX_EDGE, MAX_EDGE))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=JPEG_QUALITY)
    width, height = picture.size
    picture.close()
    out.seek(0)
    return FinishedPhoto(jpeg=out, width=width, height=height)


def _too_large(name: str) -> str:
    return f"{name} is over {MAX_PIXELS // 1_000_000} megapixels. Choose a smaller photo."
