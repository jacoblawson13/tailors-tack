# Tailors Tac (Pattern Clipper)

A private library and workspace for sewing and knitting pattern PDFs. The application is branded **Tailors Tac**; the GitHub repository and Docker project are named Pattern Clipper.

## Available features

- Create an account, sign in, and manage your own PDF library.
- Upload PDFs up to 100 MB with a title, optional designer, and Designer Tags.
- Select preset tags or add custom tags; edit them on a pattern and reuse saved tags across your account. Surrounding whitespace is trimmed, case-insensitive duplicates are rejected, and saved tags load across all API pages rather than stopping at 100.
- Open PDFs, navigate and zoom pages, and clip selected areas into a whiteboard where clips can be moved and resized.
- Add page notes and freehand drawing, and choose whether to save your reading position when leaving a pattern.
- Restore patterns from Recently Deleted during the 30-day retention period.

Saved tags and pattern data are cleared from the client cache on sign-out. Each account's library and reusable tags remain private.

## Architecture

| Layer | Implementation |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query |
| API | FastAPI, Pydantic, SQLAlchemy |
| Database and migrations | SQLite by default; Alembic migrations |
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

## Database upgrades

The backend applies Alembic migrations on container startup. Designer Tags uses migration **0010**, after the notes, drawing, and reading-position migrations already on main. It also preserves databases created by the older tags branch that used revision 0007, adding the missing reading-position column without resetting saved tags or PDFs.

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
