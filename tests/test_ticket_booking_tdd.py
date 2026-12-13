from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def _past_iso(days: int = 2) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def _claim_admin(client: TestClient) -> str:
    res = client.post(
        "/api/auth/claim-admin",
        json={
            "name": "Box Office Admin",
            "email": "admin@example.com",
            "password": "StrongAdminPassword1!",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["token"]


def _register_user(client: TestClient, email: str = "alex@example.com") -> str:
    res = client.post(
        "/api/auth/register",
        json={
            "name": "Alex Morgan",
            "email": email,
            "password": "UserPassword123!",
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["token"]


def test_unique_event_code_rejected_on_create_and_update(client: TestClient) -> None:
    admin_token = _claim_admin(client)
    user_token = _register_user(client)

    # Standard user cannot create an event
    forbidden = client.post(
        "/api/events",
        headers=_auth_headers(user_token),
        json={
            "eventCode": "CON-101",
            "name": "Unauthorized Event",
            "category": "Concert",
            "venue": "Main Hall",
            "location": "Seattle, WA",
            "dateTime": _future_iso(4),
            "priceCents": 5000,
            "totalSeats": 100,
            "description": "Should fail for non-admin user.",
        },
    )
    assert forbidden.status_code == 403

    # Admin creates first event
    first = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "CON-101",
            "name": "Autumn Jazz Quartet",
            "category": "Concert",
            "venue": "Meridian Hall",
            "location": "San Francisco, CA",
            "dateTime": _future_iso(5),
            "priceCents": 6500,
            "totalSeats": 80,
            "description": "Chamber jazz evening in the main acoustic auditorium.",
        },
    )
    assert first.status_code == 201
    first_id = first.json()["event"]["id"]

    # Duplicate event code rejected
    dup = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "con-101",
            "name": "Duplicate Code Show",
            "category": "Concert",
            "venue": "Meridian Hall",
            "location": "San Francisco, CA",
            "dateTime": _future_iso(7),
            "priceCents": 5000,
            "totalSeats": 50,
            "description": "Must be rejected because CON-101 already exists.",
        },
    )
    assert dup.status_code == 409

    # Create second event and verify updating its code to CON-101 fails
    second = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "THE-202",
            "name": "Winter Play",
            "category": "Theatre",
            "venue": "Astor Stage",
            "location": "Portland, OR",
            "dateTime": _future_iso(8),
            "priceCents": 4000,
            "totalSeats": 60,
            "description": "Evening theatre performance.",
        },
    )
    assert second.status_code == 201
    second_id = second.json()["event"]["id"]

    dup_update = client.put(
        f"/api/events/{second_id}",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "CON-101",
            "name": "Winter Play",
            "category": "Theatre",
            "venue": "Astor Stage",
            "location": "Portland, OR",
            "dateTime": _future_iso(8),
            "priceCents": 4000,
            "totalSeats": 60,
            "description": "Evening theatre performance.",
        },
    )
    assert dup_update.status_code == 409
    assert first_id != second_id


def test_booking_rules_and_atomic_seat_management(client: TestClient) -> None:
    admin_token = _claim_admin(client)
    user_token = _register_user(client, "buyer@marquee.test")
    other_token = _register_user(client, "other@marquee.test")

    created = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "CNF-300",
            "name": "Architecture Summit",
            "category": "Conference",
            "venue": "Civic Auditorium",
            "location": "Seattle, WA",
            "dateTime": _future_iso(6),
            "priceCents": 10000,
            "totalSeats": 5,
            "description": "Full-day architectural engineering conference.",
        },
    )
    assert created.status_code == 201
    event_id = created.json()["event"]["id"]

    # Invalid ticket counts (< 1 or > seatsAvailable) must fail without altering seats
    bad_zero = client.post(
        f"/api/events/{event_id}/book",
        headers=_auth_headers(user_token),
        json={"tickets": 0},
    )
    assert bad_zero.status_code == 422

    too_many = client.post(
        f"/api/events/{event_id}/book",
        headers=_auth_headers(user_token),
        json={"tickets": 6},
    )
    assert too_many.status_code == 409

    # Valid booking of 3 tickets
    booked = client.post(
        f"/api/events/{event_id}/book",
        headers=_auth_headers(user_token),
        json={"tickets": 3},
    )
    assert booked.status_code == 201
    body = booked.json()
    assert body["booking"]["tickets"] == 3
    assert body["booking"]["totalPriceCents"] == 30000
    assert body["booking"]["status"] == "confirmed"
    assert body["event"]["seatsAvailable"] == 2
    booking_id = body["booking"]["id"]

    # Admin adds 10 more seats
    added = client.post(
        f"/api/events/{event_id}/add-seats",
        headers=_auth_headers(admin_token),
        json={"seats": 10},
    )
    assert added.status_code == 200
    assert added.json()["event"]["totalSeats"] == 15
    assert added.json()["event"]["seatsAvailable"] == 12

    # Another user cannot cancel someone else's booking
    forbidden_cancel = client.post(
        f"/api/bookings/{booking_id}/cancel",
        headers=_auth_headers(other_token),
    )
    assert forbidden_cancel.status_code == 403

    # Owner cancels booking -> seats restored, double cancel rejected
    cancelled = client.post(
        f"/api/bookings/{booking_id}/cancel",
        headers=_auth_headers(user_token),
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["booking"]["status"] == "cancelled"
    assert cancelled.json()["event"]["seatsAvailable"] == 15

    double_cancel = client.post(
        f"/api/bookings/{booking_id}/cancel",
        headers=_auth_headers(user_token),
    )
    assert double_cancel.status_code == 409


def test_past_events_cannot_be_booked_and_search_filters_work(client: TestClient) -> None:
    admin_token = _claim_admin(client)
    user_token = _register_user(client)

    past = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "PST-001",
            "name": "Past Sports Meet",
            "category": "Sports",
            "venue": "Harbor Bowl",
            "location": "Seattle, WA",
            "dateTime": _past_iso(2),
            "priceCents": 2500,
            "totalSeats": 40,
            "description": "Historical track meet already completed.",
        },
    )
    assert past.status_code == 201
    past_id = past.json()["event"]["id"]

    past_book = client.post(
        f"/api/events/{past_id}/book",
        headers=_auth_headers(user_token),
        json={"tickets": 1},
    )
    assert past_book.status_code == 400

    upcoming = client.post(
        "/api/events",
        headers=_auth_headers(admin_token),
        json={
            "eventCode": "SPT-200",
            "name": "City Finals",
            "category": "Sports",
            "venue": "Metro Stadium",
            "location": "Chicago, IL",
            "dateTime": _future_iso(10),
            "priceCents": 7500,
            "totalSeats": 200,
            "description": "Championship finals under evening lights.",
        },
    )
    assert upcoming.status_code == 201

    search_res = client.get("/api/events/search?category=Sports&minPrice=50&maxPrice=100&venue=Metro")
    assert search_res.status_code == 200
    events = search_res.json()["events"]
    assert len(events) == 1
    assert events[0]["eventCode"] == "SPT-200"


def test_google_oauth_endpoints_status_and_session(client: TestClient) -> None:
    status_res = client.get("/api/auth/admin-status")
    assert status_res.status_code == 200
    status_body = status_res.json()
    assert "googleOAuthConfigured" in status_body

    url_res = client.get("/api/auth/google/url?role=user")
    if status_body["googleOAuthConfigured"]:
        assert url_res.status_code == 200
        assert "accounts.google.com/o/oauth2/v2/auth" in url_res.json()["url"]
    else:
        assert url_res.status_code == 400
        assert "GOOGLE_CLIENT_ID" in url_res.json()["detail"]

    session_res = client.get("/api/auth/session")
    assert session_res.status_code == 200
    assert session_res.json() == {"authenticated": False}

    logout_res = client.post("/api/auth/logout")
    assert logout_res.status_code == 200
    assert logout_res.json() == {"ok": True}

