# Marquee FastAPI + PostgreSQL Backend

Standalone FastAPI + PostgreSQL backend structured after the CineVec architecture (`app/api_holders`, `app/core`, `app/database`, `app/service`).

## Setup & Run (PostgreSQL + React Frontend)

1. Build the React frontend from the project root so FastAPI serves the Home, Registration, Booking, and Admin pages at `http://127.0.0.1:8000/`:
   ```bash
   npm install
   npm run build
   ```

2. Create a Python virtual environment inside `fastapi_backend/` and install dependencies:
   ```bash
   cd fastapi_backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. Configure PostgreSQL and optional Google OAuth in `fastapi_backend/.env`:
   ```env
   DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/marquee
   APP_URL=http://127.0.0.1:8000
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   ```

4. Start the FastAPI development server:
   ```bash
   fastapi dev main.py
   ```
   - Web application: `http://127.0.0.1:8000`
   - Interactive API docs: `http://127.0.0.1:8000/docs`

   *(Production alternative: `uvicorn main:app --host 127.0.0.1 --port 8000`)*

## Run TDD Tests

From inside `fastapi_backend/` with your virtual environment activated:
```bash
python -m pytest -v
```

Expected output covers the core TDD kata requirements (`test_unique_event_code_rejected_on_create_and_update`, `test_booking_rules_and_atomic_seat_management`, `test_past_events_cannot_be_booked_and_search_filters_work`, and `test_google_oauth_endpoints_status_and_session`).
