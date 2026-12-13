from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api_holders.router import api_router
from app.api_holders.routers.auth import oauth_callback_router
from app.config import settings
from app.database.session import create_db_and_tables


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.database_url:
        create_db_and_tables()
    yield


app = FastAPI(
    title="Marquee Event Ticket Booking API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.app_url] if settings.app_url else ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)
app.include_router(oauth_callback_router)
