"""The owner's photo for the figure's head, in `gym.profile_photo` (migration `dashboards_0034`).

One picture per slot: `front` is drawn on the 2D figure, `side` is accepted for a later 3D
projection. The browser has already resized and re-encoded it (which also drops EXIF and location
data); the server only checks what it is by its first bytes (never by the client's header) and how
big it is. The bytes are never logged and never in an MCP answer. The placement is integers.
"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.errors import AppError
from src.dashboards.gym.models import ProfilePhoto
from src.dashboards.service import guarded

SLOTS = ("front", "back", "side")
MAX_BYTES = 1_000_000  # under nginx's own 1 MiB body limit


class PhotoOut(BaseModel):
    """What is known of a saved photo, without its bytes: `updated_at` is the version to put in
    the picture's address."""

    model_config = ConfigDict(extra="forbid", frozen=True, from_attributes=True)

    slot: str
    content_type: str
    offset_x: int
    offset_y: int
    scale: int
    width: int
    height: int
    cutout: bool
    updated_at: datetime


class PhotosOut(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    photos: list[PhotoOut]


def sniff(data: bytes) -> str | None:
    """The image type from the magic bytes: JPEG, PNG or WebP, nothing else."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def valid_slot(slot: str) -> str:
    if slot not in SLOTS:
        raise AppError(404, "not_found", "Photo not found")
    return slot


@guarded
async def list_photos(session: AsyncSession) -> PhotosOut:
    rows = (await session.scalars(select(ProfilePhoto).order_by(ProfilePhoto.slot))).all()
    return PhotosOut(photos=[PhotoOut.model_validate(row) for row in rows])


@guarded
async def get_photo(session: AsyncSession, slot: str) -> tuple[bytes, str]:
    row = await session.get(ProfilePhoto, valid_slot(slot))
    if row is None:
        raise AppError(404, "not_found", "Photo not found")
    return row.data, row.content_type


@guarded
async def put_photo(
    session: AsyncSession,
    slot: str,
    data: bytes,
    offset_x: int,
    offset_y: int,
    scale: int,
    width: int | None,
    height: int | None,
    cutout: bool,
    now: datetime,
) -> PhotoOut:
    """Save the picture and its placement. An empty body keeps the saved picture (and its size and
    cut-out flag) and changes only the placement (422 when there is no picture yet). A picture
    needs its pixel size; a cut-out (a picture with transparency that replaces the drawn head,
    which the browser decides from the pixels) cannot be a JPEG."""
    row = await session.get(ProfilePhoto, valid_slot(slot))
    if data:
        content_type = sniff(data)
        if content_type is None:
            raise AppError(415, "unsupported_image", "Send a JPEG, PNG or WebP image")
        if width is None or height is None:
            raise AppError(422, "size_required", "Send the width and height of the picture")
        if cutout and content_type == "image/jpeg":
            raise AppError(422, "cutout_needs_alpha", "A JPEG cannot be a cut-out")
        if row is None:
            row = ProfilePhoto(slot=slot)
            session.add(row)
        row.content_type = content_type
        row.data = data
        row.width = width
        row.height = height
        row.cutout = cutout
    elif row is None:
        raise AppError(422, "empty_file", "Send the image as the request body")
    row.offset_x = offset_x
    row.offset_y = offset_y
    row.scale = scale
    row.updated_at = now
    await session.commit()
    return PhotoOut.model_validate(row)


@guarded
async def delete_photo(session: AsyncSession, slot: str) -> None:
    row = await session.get(ProfilePhoto, valid_slot(slot))
    if row is None:
        raise AppError(404, "not_found", "Photo not found")
    await session.delete(row)
    await session.commit()
