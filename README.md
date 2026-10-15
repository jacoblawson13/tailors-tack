# Pattern Clipper

A private library for sewing and knitting pattern PDFs.

**Status:** Story 1 complete: sign up, sign in, upload PDFs, and see your own library. Designer Tags are available on uploaded patterns. Runs with Docker Compose.

Designer Tags can be selected from the built-in presets or entered as custom tags. They can be edited on a pattern's detail page and reused on other patterns in the same account.

## Run it with Docker (closest to production)

```bash
cp .env.example .env                      # optional; defaults work
docker compose up --build --wait          # then open http://localhost:8080
infra/deploy-check.sh                     # 29 checks: headers, upload limits, non-root, persistence
cd frontend && pnpm install && pnpm exec playwright install chromium && pnpm e2e
```

Data lives in two Docker volumes, `pattern-clipper_sqlite-data` and `pattern-clipper_pattern-pdfs`. `docker compose down` keeps them; `docker compose down --volumes` deletes everything.

When using Safari or an iPad over plain HTTP, set `SESSION_COOKIE_SECURE=false` in `.env`. For local Safari testing, open `http://localhost:8080`; on an iPad on the same Wi-Fi, open `http://<your-computer's-IP>:8080`. Never use this setting in production.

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
