from __future__ import annotations

import secrets
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.service.event import serialize_event
from app.database.models import Booking, Event


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def serialize_booking(booking: Booking) -> dict:
    now = datetime.now(timezone.utc)
    event_start = _to_utc(booking.event.date_time)
    return {
        "id": booking.id,
        "bookingCode": booking.booking_code,
        "userId": booking.user_id,
        "eventId": booking.event_id,
        "tickets": booking.tickets,
        "totalPriceCents": booking.total_price_cents,
        "status": booking.status,
        "bookedAt": _to_utc(booking.booked_at).isoformat(),
        "cancelledAt": _to_utc(booking.cancelled_at).isoformat() if booking.cancelled_at else None,
        "eventCode": booking.event.event_code,
        "eventName": booking.event.name,
        "eventCategory": booking.event.category,
        "eventVenue": booking.event.venue,
        "eventLocation": booking.event.location,
        "eventDateTime": event_start.isoformat(),
        "eventEndsAt": _to_utc(booking.event.ends_at).isoformat(),
        "eventImageUrl": booking.event.image_url,
        "cancellable": booking.status == "confirmed" and event_start > now,
    }


def book_tickets(db: Session, user_id: int, event_id: int, tickets: int) -> dict:
    if user_id <= 0:
        raise ValueError("Please sign in with an attendee account to place ticket bookings.")

    stmt = select(Event).where(Event.id == event_id)
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    ev = db.scalar(stmt)
    if ev is None:
        raise LookupError("Event not found.")

    now = datetime.now(timezone.utc)
    if _to_utc(ev.date_time) <= now:
        raise ValueError("Past or already-started events cannot be booked.")

    if ev.seats_available < tickets:
        if ev.seats_available == 0:
            raise RuntimeError("This event is sold out.")
        raise RuntimeError(f"Only {ev.seats_available} seat(s) remaining for this event.")

    ev.seats_available -= tickets
    booking_code = f"MRQ-{secrets.randbelow(9000) + 1000}{secrets.token_hex(1).upper()}"
    booking = Booking(
        booking_code=booking_code,
        user_id=user_id,
        event_id=ev.id,
        tickets=tickets,
        total_price_cents=ev.price_cents * tickets,
        status="confirmed",
        booked_at=now,
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    db.refresh(ev)

    return {
        "booking": serialize_booking(booking),
        "event": serialize_event(ev),
    }


def list_user_bookings(db: Session, user_id: int) -> list[dict]:
    stmt = (
        select(Booking)
        .options(joinedload(Booking.event))
        .where(Booking.user_id == user_id)
        .order_by(Booking.booked_at.desc())
    )
    rows = db.scalars(stmt).all()
    return [serialize_booking(b) for b in rows]


def cancel_booking(db: Session, user_id: int, booking_id: int) -> dict:
    stmt = (
        select(Booking)
        .options(joinedload(Booking.event))
        .where(Booking.id == booking_id)
    )
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    booking = db.scalar(stmt)
    if booking is None:
        raise LookupError("Booking not found.")

    if booking.user_id != user_id:
        raise PermissionError("Only the user who made this booking can cancel it.")

    if booking.status == "cancelled":
        raise RuntimeError("This booking has already been cancelled.")

    now = datetime.now(timezone.utc)
    if _to_utc(booking.event.date_time) <= now:
        raise ValueError("Bookings cannot be cancelled after the event has started.")

    booking.status = "cancelled"
    booking.cancelled_at = now
    booking.event.seats_available = min(
        booking.event.total_seats,
        booking.event.seats_available + booking.tickets,
    )
    db.commit()
    db.refresh(booking)
    db.refresh(booking.event)

    return {
        "booking": serialize_booking(booking),
        "event": serialize_event(booking.event),
    }
