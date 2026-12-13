from __future__ import annotations

from fastapi import APIRouter

from app.api_holders.routers.auth import auth_router
from app.api_holders.routers.bookings import bookings_router
from app.api_holders.routers.events import events_router

api_router = APIRouter(prefix="/api")


@api_router.get("/health", tags=["health"])
def health_check():
    return {"ok": True}


api_router.include_router(auth_router)
api_router.include_router(events_router)
api_router.include_router(bookings_router)
