from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy.orm import Session

from app.api_holders.dependency import AuthenticatedUser, require_roles
from app.api_holders.schema.event import (
    AddSeatsRequest,
    EventCreateRequest,
    EventUpdateRequest,
)
from app.database.session import get_db
from app.service.event import (
    add_seats,
    create_event,
    delete_event,
    get_event_by_id,
    list_events,
    search_events,
    update_event,
)

events_router = APIRouter(prefix="/events", tags=["events"])


@events_router.get("")
def get_upcoming_events(
    timing: str = Query(default="upcoming"),
    db: Session = Depends(get_db),
):
    return {"events": list_events(db, timing=timing)}


@events_router.get("/search")
def search_events_endpoint(
    q: str = Query(default="", max_length=120),
    name: str = Query(default="", max_length=120),
    venue: str = Query(default="", max_length=120),
    category: str = Query(default="", max_length=40),
    startDate: str = Query(default="", max_length=32),
    endDate: str = Query(default="", max_length=32),
    minPrice: float | None = Query(default=None, ge=0),
    maxPrice: float | None = Query(default=None, ge=0),
    timing: str = Query(default="all"),
    availableOnly: bool = Query(default=False),
    sort: str = Query(default="soonest"),
    db: Session = Depends(get_db),
):
    return {
        "events": search_events(
            db,
            q=q,
            name=name,
            venue=venue,
            category=category,
            start_date=startDate,
            end_date=endDate,
            min_price=minPrice,
            max_price=maxPrice,
            timing=timing,
            available_only=availableOnly,
            sort=sort,
        )
    }


@events_router.get("/{event_id}")
def get_single_event(
    event_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
):
    ev = get_event_by_id(db, event_id)
    if ev is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return {"event": ev}


@events_router.post("", status_code=status.HTTP_201_CREATED)
def admin_create_event(
    body: EventCreateRequest,
    _admin: AuthenticatedUser = Depends(require_roles(("admin",))),
    db: Session = Depends(get_db),
):
    try:
        return {"event": create_event(db, body)}
    except ValueError as exc:
        msg = str(exc)
        code = (
            status.HTTP_409_CONFLICT
            if "already in use" in msg
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=msg)


@events_router.put("/{event_id}")
def admin_update_event(
    body: EventUpdateRequest,
    event_id: int = Path(..., gt=0),
    _admin: AuthenticatedUser = Depends(require_roles(("admin",))),
    db: Session = Depends(get_db),
):
    try:
        updated = update_event(db, event_id, body)
    except ValueError as exc:
        msg = str(exc)
        code = (
            status.HTTP_409_CONFLICT
            if "already assigned" in msg
            else status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=msg)

    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return {"event": updated}


@events_router.delete("/{event_id}")
def admin_delete_event(
    event_id: int = Path(..., gt=0),
    _admin: AuthenticatedUser = Depends(require_roles(("admin",))),
    db: Session = Depends(get_db),
):
    deleted_id = delete_event(db, event_id)
    if deleted_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return {"deletedId": deleted_id}


@events_router.post("/{event_id}/add-seats")
def admin_add_seats(
    body: AddSeatsRequest,
    event_id: int = Path(..., gt=0),
    _admin: AuthenticatedUser = Depends(require_roles(("admin",))),
    db: Session = Depends(get_db),
):
    updated = add_seats(db, event_id, body.seats)
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return {"event": updated}
