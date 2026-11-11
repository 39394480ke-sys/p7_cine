"""Browser ↔ local tracker messages; boxes are pixels in the transmitted JPEG."""
from typing import Annotated, Literal

from pydantic import Field

from .common import Contract

# Match the other fixed-length numeric arrays in contracts for JSON Schema generation.
PixelBox = Annotated[list[float], Field(min_length=4, max_length=4)]


class TrackFrame(Contract):
    seq: int
    jpeg: str  # base64 JPEG, without a data URL prefix
    init_box: PixelBox | None = None


class TrackResult(Contract):
    seq: int
    state: Literal["TRACKING", "SEARCHING", "LOST"]
    box: PixelBox | None
    ms: float
