# syntax=docker/dockerfile:1
#
# Backend image: FastAPI on uvicorn, non-root, production dependencies only.
# Build context is ./backend (so backend/.dockerignore applies):
#   docker build -f infra/docker/backend.Dockerfile backend

# ---- Stage 1: install dependencies with uv -----------------------------------
FROM python:3.14-slim AS builder

# uv ships as a tiny image; copy just the binary. Same minor version as uv.lock.
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv

WORKDIR /app

# Dependencies first, in their own layer: code changes do not reinstall them.
COPY pyproject.toml uv.lock .python-version ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev --no-install-project

COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev

# ---- Stage 2: runtime --------------------------------------------------------
FROM python:3.14-slim AS runtime

RUN groupadd --system --gid 1001 app \
    && useradd --system --uid 1001 --gid app --no-create-home app \
    && mkdir -p /data/db /data/pdfs \
    && chown -R app:app /data

WORKDIR /app
COPY --from=builder --chown=app:app /app /app

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    DATABASE_URL=sqlite:////data/db/pattern_clipper.db \
    STORAGE_DIR=/data/pdfs

USER app
EXPOSE 8000

# Apply migrations, then serve. `exec` makes uvicorn PID 1 so it receives
# docker stop's SIGTERM and shuts down cleanly. Proxy headers are trusted from
# anyone because only a proxy can reach this port: nginx in Docker Compose (the
# port is not published), or Render's own proxy when hosted there.
# Render tells the container which port to listen on through $PORT.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
