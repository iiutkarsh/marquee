from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api_holders.schema.event import EventCreateRequest, EventUpdateRequest
from app.database.models import Event


def seed_events_if_empty(db: Session) -> None:
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    count = db.scalar(select(func.count(Event.id))) or 0
    if count > 0:
        return

    now = datetime.now(timezone.utc)
    seeded = [
        Event(
            event_code="CON-101",
            name="Nocturne Quartet: Autumn Acoustics",
            category="Concert",
            venue="Meridian Concert Hall",
            location="San Francisco, CA",
            date_time=now + timedelta(days=4, hours=2),
            ends_at=now + timedelta(days=4, hours=4, minutes=30),
            price_cents=6800,
            total_seats=120,
            seats_available=34,
            description=(
                "An intimate acoustic evening featuring contemporary chamber jazz arrangements "
                "for upright bass, tenor saxophone, and grand piano."
            ),
            image_url="/src/assets/images/event_chamber_music_1797103669659.jpg",
        ),
        Event(
            event_code="CNF-204",
            name="Architectural Frontiers Symposium",
            category="Conference",
            venue="Civic Slate Auditorium",
            location="Seattle, WA",
            date_time=now + timedelta(days=9),
            ends_at=now + timedelta(days=9, hours=7),
            price_cents=14500,
            total_seats=220,
            seats_available=86,
            description=(
                "Full-day gathering of structural engineers, timber architects, and spatial "
                "designers exploring low-carbon civic spaces."
            ),
            image_url="/src/assets/images/event_design_summit_1797103669730.jpg",
        ),
        Event(
            event_code="EXH-302",
            name="Light & Concrete: Evening Vernissage",
            category="Exhibition",
            venue="Kunsthalle Annex",
            location="Portland, OR",
            date_time=now + timedelta(days=2, hours=3),
            ends_at=now + timedelta(days=2, hours=6),
            price_cents=3500,
            total_seats=90,
            seats_available=12,
            description=(
                "After-hours gallery preview of site-specific neon and brass sculptures "
                "installed inside the brutalist south atrium."
            ),
            image_url="/src/assets/images/event_gallery_night_1797103670434.jpg",
        ),
        Event(
            event_code="THE-408",
            name="The Midnight Sun — 35mm Director Cut",
            category="Theatre",
            venue="Astor Screening Room",
            location="San Francisco, CA",
            date_time=now + timedelta(days=6, hours=4),
            ends_at=now + timedelta(days=6, hours=6, minutes=30),
            price_cents=2400,
            total_seats=48,
            seats_available=0,
            description=(
                "Special archival 35mm theatrical premiere followed by an in-person Q&A "
                "with director Leo Dubois."
            ),
            image_url="/src/assets/images/event_film_premiere_1797103670404.jpg",
        ),
        Event(
            event_code="CUL-512",
            name="Nordic Harvest: Communal Tasting Table",
            category="Exhibition",
            venue="Studio 4B Kitchen",
            location="Oakland, CA",
            date_time=now + timedelta(days=13, hours=1),
            ends_at=now + timedelta(days=13, hours=4),
            price_cents=11000,
            total_seats=16,
            seats_available=6,
            description=(
                "Five-course seasonal fermentation and wood-fired tasting showcase served at "
                "a single hand-planed oak communal table."
            ),
            image_url="/src/assets/images/event_culinary_table_1797103670303.jpg",
        ),
        Event(
            event_code="CON-601",
            name="Timber & Brass: Season Opening Gala",
            category="Concert",
            venue="Grand Timber Hall",
            location="Chicago, IL",
            date_time=now + timedelta(days=18, hours=2),
            ends_at=now + timedelta(days=18, hours=5),
            price_cents=9500,
            total_seats=180,
            seats_available=64,
            description=(
                "Opening orchestral showcase celebrating our newly commissioned fluted oak "
                "concert hall with premiere works for brass and strings."
            ),
            image_url="/src/assets/images/hero_auditorium_hall_1797103669617.jpg",
        ),
        Event(
            event_code="SPT-099",
            name="Civic Track & Field Invitational",
            category="Sports",
            venue="Harbor Athletic Bowl",
            location="Seattle, WA",
            date_time=now - timedelta(days=2),
            ends_at=now - timedelta(days=2) + timedelta(hours=3),
            price_cents=2800,
            total_seats=80,
            seats_available=19,
            description=(
                "Evening twilight track meet featuring middle-distance relays and regional "
                "club championships."
            ),
            image_url="poster:stagecraft",
        ),
    ]
    db.add_all(seeded)
    db.commit()


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def serialize_event(ev: Event) -> dict:
    return {
        "id": ev.id,
        "eventCode": ev.event_code,
        "name": ev.name,
        "category": ev.category,
        "venue": ev.venue,
        "location": ev.location,
        "dateTime": _to_utc(ev.date_time).isoformat(),
        "endsAt": _to_utc(ev.ends_at).isoformat(),
        "priceCents": ev.price_cents,
        "totalSeats": ev.total_seats,
        "seatsAvailable": ev.seats_available,
        "description": ev.description,
        "imageUrl": ev.image_url,
        "createdAt": _to_utc(ev.created_at).isoformat(),
    }


def list_events(db: Session, timing: str = "upcoming") -> list[dict]:
    now = datetime.now(timezone.utc)
    stmt = select(Event)
    if timing == "upcoming":
        stmt = stmt.where(Event.date_time > now)
    elif timing == "past":
        stmt = stmt.where(Event.date_time <= now)
    stmt = stmt.order_by(Event.date_time.asc())
    rows = db.scalars(stmt).all()
    return [serialize_event(ev) for ev in rows]


def search_events(
    db: Session,
    *,
    q: str = "",
    name: str = "",
    venue: str = "",
    category: str = "",
    start_date: str = "",
    end_date: str = "",
    min_price: float | None = None,
    max_price: float | None = None,
    timing: str = "all",
    available_only: bool = False,
    sort: str = "soonest",
) -> list[dict]:
    now = datetime.now(timezone.utc)
    stmt = select(Event)

    if timing == "upcoming":
        stmt = stmt.where(Event.date_time > now)
    elif timing == "past":
        stmt = stmt.where(Event.date_time <= now)

    if available_only:
        stmt = stmt.where(Event.seats_available > 0, Event.date_time > now)

    if category and category != "All":
        stmt = stmt.where(func.lower(Event.category) == category.strip().lower())

    if name.strip():
        stmt = stmt.where(Event.name.ilike(f"%{name.strip()}%"))

    if venue.strip():
        term = f"%{venue.strip()}%"
        stmt = stmt.where(or_(Event.venue.ilike(term), Event.location.ilike(term)))

    if q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Event.event_code.ilike(term),
                Event.name.ilike(term),
                Event.category.ilike(term),
                Event.venue.ilike(term),
                Event.location.ilike(term),
                Event.description.ilike(term),
            )
        )

    if start_date.strip():
        start_dt = datetime.fromisoformat(start_date.strip()).replace(tzinfo=timezone.utc)
        stmt = stmt.where(Event.date_time >= start_dt)

    if end_date.strip():
        end_dt = (
            datetime.fromisoformat(end_date.strip()).replace(tzinfo=timezone.utc)
            + timedelta(days=1)
            - timedelta(milliseconds=1)
        )
        stmt = stmt.where(Event.date_time <= end_dt)

    if min_price is not None:
        stmt = stmt.where(Event.price_cents >= round(min_price * 100))

    if max_price is not None:
        stmt = stmt.where(Event.price_cents <= round(max_price * 100))

    if sort == "price_asc":
        stmt = stmt.order_by(Event.price_cents.asc())
    elif sort == "price_desc":
        stmt = stmt.order_by(Event.price_cents.desc())
    elif sort == "seats_desc":
        stmt = stmt.order_by(Event.seats_available.desc())
    else:
        stmt = stmt.order_by(Event.date_time.asc())

    rows = db.scalars(stmt).all()
    return [serialize_event(ev) for ev in rows]


def get_event_by_id(db: Session, event_id: int) -> dict | None:
    ev = db.get(Event, event_id)
    return serialize_event(ev) if ev else None


def create_event(db: Session, payload: EventCreateRequest) -> dict:
    existing = db.scalar(
        select(Event).where(func.upper(Event.event_code) == payload.eventCode)
    )
    if existing is not None:
        raise ValueError(f'Event code "{payload.eventCode}" is already in use.')

    start_dt = _to_utc(payload.dateTime)
    end_dt = _to_utc(payload.endsAt) if payload.endsAt else (start_dt + timedelta(hours=2))
    if end_dt <= start_dt:
        raise ValueError("End time must be after the start time.")

    ev = Event(
        event_code=payload.eventCode,
        name=payload.name.strip(),
        category=payload.category.strip(),
        venue=payload.venue.strip(),
        location=payload.location.strip(),
        date_time=start_dt,
        ends_at=end_dt,
        price_cents=payload.priceCents,
        total_seats=payload.totalSeats,
        seats_available=payload.totalSeats,
        description=payload.description.strip(),
        image_url=payload.imageUrl.strip(),
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return serialize_event(ev)


def update_event(db: Session, event_id: int, payload: EventUpdateRequest) -> dict | None:
    ev = db.get(Event, event_id)
    if ev is None:
        return None

    duplicate = db.scalar(
        select(Event).where(
            func.upper(Event.event_code) == payload.eventCode,
            Event.id != event_id,
        )
    )
    if duplicate is not None:
        raise ValueError(f'Event code "{payload.eventCode}" is already assigned to another event.')

    start_dt = _to_utc(payload.dateTime)
    end_dt = _to_utc(payload.endsAt) if payload.endsAt else (start_dt + timedelta(hours=2))
    if end_dt <= start_dt:
        raise ValueError("End time must be after the start time.")

    booked_seats = ev.total_seats - ev.seats_available
    if payload.totalSeats < booked_seats:
        raise ValueError(
            f"Total seats cannot be less than the {booked_seats} seats already booked."
        )

    ev.event_code = payload.eventCode
    ev.name = payload.name.strip()
    ev.category = payload.category.strip()
    ev.venue = payload.venue.strip()
    ev.location = payload.location.strip()
    ev.date_time = start_dt
    ev.ends_at = end_dt
    ev.price_cents = payload.priceCents
    ev.total_seats = payload.totalSeats
    ev.seats_available = payload.totalSeats - booked_seats
    ev.description = payload.description.strip()
    ev.image_url = payload.imageUrl.strip()

    db.commit()
    db.refresh(ev)
    return serialize_event(ev)


def delete_event(db: Session, event_id: int) -> int | None:
    ev = db.get(Event, event_id)
    if ev is None:
        return None
    db.delete(ev)
    db.commit()
    return event_id


def add_seats(db: Session, event_id: int, seats: int) -> dict | None:
    stmt = select(Event).where(Event.id == event_id)
    if db.bind and db.bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    ev = db.scalar(stmt)
    if ev is None:
        return None

    ev.total_seats += seats
    ev.seats_available += seats
    db.commit()
    db.refresh(ev)
    return serialize_event(ev)
