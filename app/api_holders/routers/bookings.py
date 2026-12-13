from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy.orm import Session

from app.api_holders.dependency import AuthenticatedUser, get_current_user
from app.api_holders.schema.booking import BookTicketsRequest
from app.database.session import get_db
from app.service.booking import book_tickets, cancel_booking, list_user_bookings

bookings_router = APIRouter(tags=["bookings"])


@bookings_router.post("/events/{event_id}/book", status_code=status.HTTP_201_CREATED)
def create_event_booking(
    body: BookTicketsRequest,
    event_id: int = Path(..., gt=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return book_tickets(db, user.id, event_id, body.tickets)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@bookings_router.get("/bookings/me")
def get_my_bookings(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {"bookings": list_user_bookings(db, user.id)}


@bookings_router.post("/bookings/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: int = Path(..., gt=0),
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return cancel_booking(db, user.id, booking_id)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
