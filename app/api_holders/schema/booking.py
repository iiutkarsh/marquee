from __future__ import annotations

from pydantic import BaseModel, Field


class BookTicketsRequest(BaseModel):
    tickets: int = Field(..., ge=1, le=20)


class BookingResponse(BaseModel):
    id: int
    bookingCode: str
    userId: int
    eventId: int
    tickets: int
    totalPriceCents: int
    status: str
    bookedAt: str
    cancelledAt: str | None
    eventCode: str
    eventName: str
    eventCategory: str
    eventVenue: str
    eventLocation: str
    eventDateTime: str
    eventEndsAt: str
    eventImageUrl: str
    cancellable: bool
