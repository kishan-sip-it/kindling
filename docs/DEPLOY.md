# Deploying Kindling v2 (owner runbook)

This is the checklist for putting branch `v2` live (spec §11 steps 2–7). Every
step that touches production, Vercel settings or a Neon database is marked
**owner runs, after approval**. Nobody else runs those steps, and no script in
this repo runs them for you.

Hosting: one new Vercel project (`kindling-app`) at the repo root serves the
Vite build from `frontend/dist` and the FastAPI app as one Python function
(`api/index.py`), same origin, so session cookies just work. The old projects
`kindling` and `kindling-api` are not modified. Since the first `v2` commit,
`backend/vercel.json` and `frontend/vercel.json` hold
`{"git": {"deploymentEnabled": false}}`, so those old projects build nothing
from `v2` and nothing from the later merge into `main`.

Commands below run from `backend/` with the virtualenv active. Use the
**direct (unpooled)** Neon URL for Alembic and `verify_schema.py`. Never paste
a URL into a shell history you share, and never commit one.

## Preview status (done 2026-12-15)

Steps 2–4 are done for the **preview only**:

- Vercel project `kindling-app` (scope `kishan11`) exists, linked to
  `kishan-sip-it/kindling`. Pushes to `v2` build previews.
- Neon database `kindling-preview-db` (Vercel Marketplace, free) is connected
  to the **Preview** environment of `kindling-app` only. It is migrated to
  head and marked `preview`. It holds no production data.
- Preview env vars (branch `v2`): `APP_ENV=preview`, `JWT_SECRET_KEY` and
  `CRON_SECRET` (random, sensitive). `DATABASE_URL` and
  `DATABASE_URL_UNPOOLED` come from the Neon integration.
- The **Production** scope of `kindling-app` is empty. `kindling` and
  `kindling-api` are untouched.
- Stable preview URL: `https://kindling-app-git-v2-kishan11.vercel.app`.
  Vercel Authentication is on: sign in to Vercel to open it.

What is left for the owner: step 6 (review) and step 7 (cutover).

---

## Step 2. New Vercel project — owner runs, after approval

- [ ] In the Vercel dashboard create project **`kindling-app`**, linked to the
      same GitHub repo. Root Directory = repo root. Framework preset "Other".
- [ ] Leave the build settings empty: the root `vercel.json` sets
      `installCommand`, `buildCommand`, `outputDirectory`, the rewrites, the
      security headers, the Python function and the daily cron.
- [ ] The Python version comes from the root `.python-version` (`3.12`).
- [ ] Do **not** change anything on `kindling` or `kindling-api`.

## Step 3. Separate preview database — owner runs, after approval

The preview is reachable through the demo button, so it must never contain
production rows.

- [ ] Create **either** a Neon branch `v2-preview` as a **schema-only** branch
      of the production project, **or** a new free Neon project
      `kindling-v2-preview`. Never use a normal (data) branch of production.
- [ ] Migrate it and mark it:

  ```bash
  export DATABASE_URL="<preview direct URL>"
  alembic upgrade head
  python -m app.cli mark-db --env preview   # refuses if `main` holds any user or lead
  unset DATABASE_URL
  ```

- [ ] Without the marker the preview answers 503 `wrong_database` on every
      `/api` route except `/api/health` (spec §6.2.10). That is expected.

## Step 4. Env vars on `kindling-app` — owner runs, after approval

Scope: **Preview** only, Git branch **`v2`** only.

- [ ] `DATABASE_URL` — pooled URL of the preview database.
- [ ] `DATABASE_URL_UNPOOLED` — direct URL of the preview database.
- [ ] `JWT_SECRET_KEY` — a new random value of at least 48 bytes, for example
      `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Never the
      production secret.
- [ ] `APP_ENV=preview`
- [ ] `CRON_SECRET` — a new random value.
- [ ] The **Production** scope of `kindling-app` stays empty until cutover.
- [ ] Nobody touches the env vars of `kindling-api`.

## Step 5. Optional private rehearsal — owner runs, after approval

- [ ] Create a Neon branch **with data** from production. Never attach it to
      any Vercel project.
- [ ] Against that branch (direct URL):

  ```bash
  python scripts/verify_schema.py --url "<rehearsal direct URL>"
  # Only if the sole difference is the hand-added users.is_active, run the reconcile script below, then verify again.
  DATABASE_URL="<rehearsal direct URL>" alembic stamp 0001_baseline
  DATABASE_URL="<rehearsal direct URL>" alembic upgrade head
  ```

- [ ] Smoke checks against a local v2 API on the branch: `/api/health?deep=1`,
      admin sign-in, a lead list, a status change, a note, a public form submit.
- [ ] **v1 on the upgraded copy:** check out `main` in a separate worktree
      (`git worktree add ../kindling-v1 main`), start the v1 API there with
      `uvicorn` on a free local port and the rehearsal URL, then prove v1
      login, lead list, status change, note and public submit still work
      (spec §3.1 v1 write compatibility). Remove the worktree after.
- [ ] Delete the rehearsal branch.

### Reconcile script for `users.is_active` (spec §3.2, 0001)

Use only when `verify_schema.py` reports the hand-added `users.is_active`
(nullable or with a default) as the **only** difference, and only after the
backup branch exists:

```sql
UPDATE users SET is_active = true WHERE is_active IS NULL;
ALTER TABLE users ALTER COLUMN is_active SET NOT NULL;
```

Then run `verify_schema.py` again. Any other difference stops the cutover.

## Step 6. Owner review

- [ ] Open the `v2` preview URL of `kindling-app` (Vercel Authentication on
      previews stays on). Try the demo, sign in, walk every screen at phone,
      laptop and wide-screen sizes.

## Step 7. Cutover — owner runs, after approval, in this order

1. [ ] **Backup:** create a Neon backup branch of production
       (e.g. `backup-before-v2-<date>`).
2. [ ] **Verify:** `python scripts/verify_schema.py --url "<production direct URL>"`.
       Stop on any difference (apply the reconcile script above only for the
       `is_active` case, then verify again).
3. [ ] **Migrate** (direct URL):

   ```bash
   DATABASE_URL="<production direct URL>" alembic stamp 0001_baseline
   DATABASE_URL="<production direct URL>" alembic upgrade head
   ```

4. [ ] **Env:** set the **Production** env vars of `kindling-app`:
       `DATABASE_URL` (production pooled), `DATABASE_URL_UNPOOLED`
       (production direct), a **new** `JWT_SECRET_KEY`, `APP_ENV=production`,
       `CRON_SECRET`.
5. [ ] **Merge** `v2` into `main`; `kindling-app` builds production. The old
       projects build nothing (`deploymentEnabled: false`).
6. [ ] **Smoke test:** `/api/health?deep=1`, "Try the live demo", admin
       sign-in, a public form submit.
7. [ ] **Switch the public URL** to `kindling-app` (the owner chooses the alias).

### Rollback

- Keep the old projects for **one week**. Their current v1 production
  deployments stay live; the merge does not rebuild them. The server defaults
  on every new `NOT NULL` column keep the old v1 API writing into workspace
  `main`, so pointing the public URL back at the old projects is a full
  rollback for traffic.
- After the week, disconnect the old projects' Git builds.
- If the data itself must go back, restore from the Neon backup branch of
  step 7.1.

### Downgrade limits

- Every migration has a `downgrade()`, and the build is additive (no v1 column
  or table is dropped). `alembic downgrade 0001_baseline` returns to the v1
  shape, but data created in v2-only tables and columns (workspaces other than
  `main`, tasks, tags, saved views, notifications, audit events, deal values,
  activity kinds) is lost on the way down. Emails stay lowercased.
- Prefer the backup branch over a downgrade on production.

### Mixed-case emails during the rollback week

Migration 0002 lowercases every stored email. v1 compares emails exactly, so a
v1 user who types `Priya@Example.com` into the old app no longer matches
`priya@example.com`. During the rollback week such users type their email in
lowercase, or use v2, which normalises it.

## Vercel Hobby limits

- One cron per day: `/api/cron/daily` at 03:00 UTC (demo purge and daily
  housekeeping), authorised by `CRON_SECRET`.
- Function time limit: the import runs in 250-row batches and the export is
  streamed, so neither needs a long request.
- Hobby is for non-commercial use.
