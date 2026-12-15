# Kindling — sales desk for small teams

Kindling is the daily desk for a 3–10 person sales team: catch every lead from
a public form, follow up on time, and see the whole pipeline. It has a Today
screen (follow-ups, first responses, triage, leads going cold), a lead list
and a board from Spark to Ablaze, a lead page with a timeline and next steps,
tasks, reports, team admin and settings.

Stages are stored as `new / contacted / qualified / won / lost` and shown as
**Spark → Warming → Catching → Ablaze / Ash** (a workspace setting switches to
the plain names; tooltips always show both).

## Live

Live URL: *(the owner adds it after cutover; see `docs/DEPLOY.md`)*

**Click "Try the live demo".** It creates a private sandbox workspace with
sample data (40 leads, tasks, a timeline) that only you can see and that
resets after 24 hours. No sign-up, and no shared demo password exists
anywhere.

## Architecture

- **Backend** (`backend/`): FastAPI, SQLAlchemy 2, psycopg 3, Alembic, PyJWT
  cookie sessions, bcrypt. Every tenant row carries `workspace_id`; queries go
  through `app/scoping.py` and `app/services/`. Production data lives in
  workspace `main`; each demo visitor gets a throwaway workspace.
- **Frontend** (`frontend/`): Vite, React 18, TypeScript, TanStack Query,
  React Router, Tailwind with CSS-variable tokens, Radix, dnd-kit, cmdk.
- **Hosting**: one Vercel project at the repo root. `vercel.json` builds the
  frontend into `frontend/dist` and serves FastAPI as one Python 3.12
  function (`api/index.py`) on the same origin, with a daily cron on
  `/api/cron/daily`. Database: Neon Postgres (free tier). Vercel Hobby limits
  apply (one cron a day, function time limit, non-commercial).

## Local setup

Needs Python 3.12+ (3.14 works), Node 22 and Docker.

```bash
# Postgres 16 for development and tests, on 127.0.0.1:55439
backend/scripts/test-db.sh up

cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
export APP_ENV=development
export DATABASE_URL=postgresql+psycopg://kindling:test@127.0.0.1:55439/kindling_test
export JWT_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
alembic upgrade head
python -m app.cli create-admin --email you@example.com --name "Your Name" --workspace main
python -m app.cli seed-sample --workspace main     # optional sample data
uvicorn app.main:app --host 127.0.0.1 --port 8000

# second terminal
cd frontend
npm install
npm run dev        # http://127.0.0.1:5299, /api is proxied to 127.0.0.1:8000
```

`backend/scripts/test-db.sh down` removes the database container.

## Tests

```bash
# backend: 411 tests on real Postgres 16 (unit, API, permissions, isolation, migrations)
cd backend && . .venv/bin/activate && eval "$(scripts/test-db.sh env)"
ruff check . && pytest

# frontend: 144 Vitest tests, lint, typecheck, build
cd frontend
npm run lint && npm run typecheck && npm test && npm run build

# end-to-end: 81 Playwright tests at 390, 1366 and 1920 px (plus a 768 px layout sweep)
eval "$(../backend/scripts/test-db.sh env)"
npx playwright install chromium
npx playwright test
```

The end-to-end run starts its own servers (`uvicorn` on 127.0.0.1:58001 and
`vite preview` on 127.0.0.1:54173) against the `kindling_e2e_test` database,
which it rebuilds from scratch each run. It covers the public form to a won
deal, the demo and its isolation, lost reasons, a 300-row CSV import, CSV
export escaping, team deactivation, admin-only screens, session expiry, and a
layout check on every screen at every width (no sideways scroll, shared left
edge, full use of wide screens, axe with no serious or critical issues, no
console errors).

CI (`.github/workflows/ci.yml`) runs all of the above on every push and pull
request to `main` and `v2`, plus `alembic check` and dependency audits
(warnings only).

## Migrations

Alembic migrations live in `backend/alembic/versions/`. `0001_baseline` is
the exact v1 schema: it is **stamped** on the existing production database,
never run there. Every later migration is additive with a `downgrade()`.

## Deploying

See [`docs/DEPLOY.md`](docs/DEPLOY.md): the owner checklist for the new
Vercel project, the separate preview database, env vars, the rehearsal, the
cutover and rollback.
