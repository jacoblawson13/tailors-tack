# Tailor's Tack (Pattern Clipper)

A private library and workspace for sewing and knitting pattern PDFs. The application is branded **Tailor's Tack**; the GitHub repository and Docker project are named Pattern Clipper.

## Available features

- Create an account, sign in, and manage your own PDF library.
- Upload PDFs up to 100 MB with a title, optional designer, and Designer Tags.
- Select preset tags or add custom tags; edit them on a pattern and reuse saved tags across your account. Surrounding whitespace is trimmed, case-insensitive duplicates are rejected, and saved tags load across all API pages rather than stopping at 100.
- Tag saved clips with freeform kinds such as yardage, sizing, and instructions. Edit or remove tags in the Clips whiteboard or the library’s **All clips** view.
- Search the entire library by pattern title, designer, Designer Tags, or clip tags. **All clips** also searches clip titles and filters an exact clip tag across every active pattern; search and filter work together and stay in the URL when paging or reloading.
- Open PDFs, navigate and zoom pages, and clip selected areas into a whiteboard where clips can be moved and resized.
- Add page notes and freehand drawing, and choose whether to save your reading position when leaving in the app; closing, reloading, or backgrounding the browser also preserves the current page.
- Record each time you make a pattern as a project with a name, size, and fabric description; keep notes for the whole pattern apart from notes for one project.
- Restore patterns from Recently Deleted during the 30-day retention period.

Saved tags and pattern data are cleared from the client cache on sign-out. Each account's library and reusable tags remain private.

## Backlog 4 demo checklist

1. Upload two sample PDFs with different titles and designers. Choose a preset Designer Tag and add a custom tag. Open a pattern, edit its Designer Tags, save, and reload.
2. On each pattern, use **Clip an area**, save a clip, switch to **Clips**, select the clip, choose **Edit tags**, enter `yardage`, and save. Tag another clip `instructions`.
3. Return to **My patterns**. Search by a title, a designer, and a Designer Tag separately. Confirm that unrelated patterns disappear; use **Clear search** between examples.
4. Choose **All clips**, enter `yardage` in **Filter by clip tag**, and press **Search**. Both patterns’ yardage clips appear with source links and previews; the instructions clip does not. Search can further narrow this list.
5. Reload. The filter and saved tags remain. Edit or remove a clip tag from this view and save. A second account must not see the first account’s patterns or clips.

Tag entry trims surrounding whitespace and rejects blanks and duplicates ignoring case. Search is a literal substring match (including `%`, `_`, quotes and backslashes); the clip-tag filter is an exact match ignoring ASCII case and surrounding whitespace. Deleted clips and patterns never appear in the active library. Pagination retains search and filter parameters. SQLite’s built-in case conversion handles ASCII case; non-ASCII text still matches literally.

## Architecture

| Layer | Implementation |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query |
| API | FastAPI, Pydantic, SQLAlchemy |
| Database and migrations | SQLite by default, PostgreSQL when hosted; Alembic migrations |
| API contract | Generated OpenAPI schema and TypeScript types |
| Website | nginx serves the production frontend and proxies same-origin API requests |
| Runtime | Docker Compose, with an optional Codespaces networking override |

## Run it with Docker (closest to production)

```bash
cp .env.example .env                      # optional; defaults work
docker compose up --build --wait          # then open http://localhost:8080
infra/deploy-check.sh                     # 29 checks: headers, upload limits, non-root, persistence
cd frontend && pnpm install && pnpm exec playwright install chromium && pnpm e2e
```

Data lives in two Docker volumes, `pattern-clipper_sqlite-data` and `pattern-clipper_pattern-pdfs`. `docker compose down` keeps them; `docker compose down --volumes` deletes everything.

When using Safari or an iPad over plain HTTP, set `SESSION_COOKIE_SECURE=false` in `.env`. For local Safari testing, open `http://localhost:8080`; on an iPad on the same Wi-Fi, open `http://<your-computer's-IP>:8080`. Never use this setting in production.

## GitHub Codespaces

Use the shared-network override if the normal stack serves the page shell but API requests hang after the Codespace resumes. Stop an existing standard stack first, preserving its database and PDF volumes:

```bash
docker compose down
export COMPOSE_FILE=docker-compose.yml:docker-compose.codespaces.yml
docker compose up --build -d --wait
bash infra/deploy-check.sh
```

Open the private forwarded address for port **8080** in the Codespaces Ports panel. Port 8000 stays unpublished. The override shares the backend network namespace with nginx; it does not change the standard deployment configuration. Keep COMPOSE_FILE set for subsequent Compose commands. The deployment check restarts the backend before nginx and verifies that the session and uploaded PDF survive.

Do not use docker compose down --volumes when preserving existing patterns.

## Hosting on Render (free)

`render.yaml` is a Render Blueprint for the free plan. Render's free web service wipes its disk whenever it sleeps, restarts or redeploys, so the hosted app keeps its data in Supabase instead:

| Piece | Where | Free-plan limits (checked 2026-10-20) |
| --- | --- | --- |
| React app | Render static site `tailorstack` (https://tailorstack.onrender.com) | Never sleeps. Forwards `/api/*` to the backend so the browser sees one site. |
| API | Render web service `tailors-tac-api` (the same Docker image as Compose) | Sleeps after 15 idle minutes; the next visit takes about a minute. 512 MB RAM. |
| Database | Supabase Postgres | 500 MB. The project pauses after a week with no activity (un-pause it in the dashboard). |
| PDFs | Supabase Storage, private bucket `patterns` | 1 GB in total, **50 MB per file** (the app itself allows 100 MB). |

Setup, once:

1. **Supabase:** create a project in the East US (Ohio) region. In Storage, create a **private** bucket named `patterns`. Copy three things: the project URL, a secret key (Project Settings, API Keys), and the **Session pooler** connection string (Connect button). Use the Session pooler, not the direct connection, because Render cannot reach IPv6-only addresses, and not the Transaction pooler, which breaks psycopg's prepared statements.
2. **Render:** New, Blueprint, pick this repository. Render reads `render.yaml` and asks for `DATABASE_URL`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. Paste them.
3. If Render named the backend anything other than `tailors-tac-api`, change the `/api/*` rewrite in `render.yaml` to its real address.
4. Check it by hand: `https://tailorstack.onrender.com/api/v1/health` shows `"database":"ok"`; then sign up, upload a small PDF and open it. (`infra/deploy-check.sh` expects nginx, so it does not fit this setup.)

Both services redeploy on every push to `main` that touches their folder. The secret key gives full access to the bucket: keep it in Render's environment settings only, never in the repo or the frontend.

To try the Supabase store locally, set `FILE_STORE=supabase` and the three `SUPABASE_*` values in `backend/.env`.

## Database upgrades

The backend applies Alembic migrations on container startup. Designer Tags uses migration **0010**, after the notes, drawing, and reading-position migrations already on main. It also preserves databases created by the older tags branch that used revision 0007, adding the missing reading-position column without resetting saved tags or PDFs.

Migration **0011** adds a non-null JSON tag list to existing clips, defaulting to `[]`. Existing pattern Designer Tags, files, clips, and whiteboard geometry are retained. No data reset is required.

## Develop without Docker

### Prerequisites

- [uv](https://docs.astral.sh/uv/), which installs Python 3.14 for you
- Node 24 LTS, with Corepack enabled: `corepack enable`

### Backend

```bash
cd backend
uv sync                                   # create .venv from uv.lock
cp .env.example .env                      # needed locally: turns off HTTPS-only cookies
uv run --env-file .env alembic upgrade head
uv run --env-file .env uvicorn app.main:app --reload   # http://localhost:8000/docs
```

Checks:

```bash
uv run ruff check . && uv run ruff format --check .
uv run mypy
uv run pytest --cov=app --cov-report=term-missing:skip-covered --cov-report=html --cov-fail-under=80
```

### Frontend

```bash
cd frontend
pnpm install
pnpm dev                                  # http://localhost:5173, proxies /api to :8000
```

Run the backend at the same time (see above). The app expects the API on its own origin.

Checks:

```bash
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test:cov
```

`--env-file .env` is how settings reach the app: the app reads plain environment variables and does not load `.env` by itself (see DECISIONS.md).

## When the API changes

The frontend's types come from the backend's OpenAPI schema. After changing an endpoint or schema:

```bash
cd backend && uv run python -m scripts.export_openapi ../frontend/src/api/openapi.json
cd ../frontend && pnpm generate:api
```

Commit both files. CI fails if they are stale.

## More

- `DECISIONS.md`: every choice with a real alternative, plus open product-owner questions.
- `CHANGELOG.md`: what changed.
