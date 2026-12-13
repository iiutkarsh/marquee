# Marquee FastAPI + PostgreSQL Backend

Standalone FastAPI + PostgreSQL backend structured after the CineVec architecture (`app/api_holders`, `app/core`, `app/database`, `app/service`).

## Setup & Run (PostgreSQL)

1. Create a virtual environment and install dependencies:
   ```bash
   cd fastapi_backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. Configure PostgreSQL and optional Google OAuth in `.env`:
   ```env
   DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/marquee
   APP_URL=http://localhost:3000
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   ```

3. Start the FastAPI server:
   ```bash
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```

## Run TDD Tests

```bash
pytest -v
```
