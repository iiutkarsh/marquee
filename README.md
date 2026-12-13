# Marquee FastAPI + PostgreSQL Backend
## Live Demo - Check out the live project here: [View Live Site](https://bookmarquee.vercel.app)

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

# MY AI Usage

- **Pydantic `EmailStr` validation diagnosis:** Traced HTTP 422 failures in the TDD suite to reserved special-use `.test` TLDs being rejected by `email-validator`; remediated by migrating fixtures to RFC-compliant `@example.com` addresses.
- **Test-suite triage via FastAPI response introspection:** Surfaced the `detail` array (`loc`, `msg`, `type`) from `res.text` to localize schema-level rejections in the `/api/auth/claim-admin` endpoint.
- **Route-handler and request-schema auditing:** Inspected `auth_claim_admin`, `RegisterRequest`, and associated `Field` constraints to isolate payload mismatches against declared validators.
- **Git workflow remediation:** Identified a malformed `git commit` invocation (missing `-m` subcommand) that left staged changes uncommitted and caused a misleading "Everything up-to-date" push result.
- **Secret-exposure mitigation:** Advised credential rotation for the leaked Google OAuth client secret and verification that `.env` remains untracked.
- **Frontend UI development with AI Studio:** Utilized Google AI Studio to prototype and generate the Vite + React + TypeScript frontend interface, structuring page layouts, responsive components, and styling.
- **Monorepo-to-serverless deployment architecture:** Designed a combined Vite + FastAPI topology for Vercel using an `api/index.py` ASGI shim, `sys.path` injection of `fastapi_backend`, and `vercel.json` rewrites for `/api/*` and `/auth/callback`.
- **Vercel configuration debugging:** Resolved an empty/invalid `vercel.json`, Multi-Services preset (`?framework=services`) schema conflicts, and project-slug collisions during import.
- **Custom-domain and DNS wiring:** Mapped `bookmarquee.duckdns.org` to Vercel, accounting for DuckDNS's A-record-only limitation and TLS certificate provisioning.
- **Google OAuth 2.0 redirect-URI reconciliation:** Aligned `APP_URL`, Authorized JavaScript Origins, and Authorized Redirect URIs to eliminate `redirect_uri_mismatch` (Error 400) across localhost, `*.vercel.app`, and custom-domain origins.
- **Popup-blocker circumvention in OAuth flow:** Diagnosed `window.open()` invoked after an `await` (expired user-activation gesture) and proposed synchronous blank-popup priming or full-page redirect as remedies.
