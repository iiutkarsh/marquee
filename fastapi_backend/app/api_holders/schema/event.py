from __future__ import annotations

import re
from datetime import datetime
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator


EVENT_CODE_RE = re.compile(r"^[A-Z0-9-]{2,24}$")


def _validate_safe_image_url(value: str) -> str:
    trimmed = value.strip()
    if trimmed.startswith("poster:") and re.match(r"^poster:[a-z0-9_-]+$", trimmed, re.I):
        return trimmed
    if trimmed.startswith("/src/assets/") and ".." not in trimmed:
        return trimmed
    parsed = urlparse(trimmed)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return trimmed
    raise ValueError("Image URL must be an http(s) URL, /src/assets/ path, or poster preset.")


class EventBaseRequest(BaseModel):
    eventCode: str = Field(..., min_length=2, max_length=24)
    name: str = Field(..., min_length=3, max_length=140)
    category: str = Field(..., min_length=2, max_length=40)
    venue: str = Field(..., min_length=2, max_length=120)
    location: str = Field(..., min_length=2, max_length=120)
    dateTime: datetime
    endsAt: datetime | None = None
    priceCents: int = Field(..., ge=0, le=10_000_000)
    totalSeats: int = Field(..., ge=1, le=100_000)
    description: str = Field(..., min_length=10, max_length=1000)
    imageUrl: str = Field(default="poster:stagecraft", min_length=1, max_length=500)

    @field_validator("eventCode")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        normalized = v.strip().upper()
        if not EVENT_CODE_RE.match(normalized):
            raise ValueError("Event code must be 2–24 alphanumeric or hyphen characters.")
        return normalized

    @field_validator("imageUrl")
    @classmethod
    def check_image_url(cls, v: str) -> str:
        return _validate_safe_image_url(v)


class EventCreateRequest(EventBaseRequest):
    pass


class EventUpdateRequest(EventBaseRequest):
    pass


class AddSeatsRequest(BaseModel):
    seats: int = Field(..., ge=1, le=10_000)


class EventResponse(BaseModel):
    id: int
    eventCode: str
    name: str
    category: str
    venue: str
    location: str
    dateTime: str
    endsAt: str
    priceCents: int
    totalSeats: int
    seatsAvailable: int
    description: str
    imageUrl: str
    createdAt: str
