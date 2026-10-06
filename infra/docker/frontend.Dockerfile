# syntax=docker/dockerfile:1
#
# Frontend image: the Vite build served by nginx, which also proxies /api to the backend.
# Build context is ./frontend (so frontend/.dockerignore applies). nginx.conf comes
# from the named build context "infra" (see docker-compose.yml):
#   docker build -f infra/docker/frontend.Dockerfile --build-context infra=infra/docker frontend

# ---- Stage 1: build the static site ------------------------------------------
FROM node:24-slim AS build

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
# Corepack installs the exact pnpm version named in package.json's packageManager.
RUN corepack enable

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# ---- Stage 2: serve with nginx as a non-root user ----------------------------
# nginx-unprivileged is NGINX's official image that runs as uid 101 and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime

COPY --from=infra nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
