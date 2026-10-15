#!/usr/bin/env bash
# Deployment check for the Docker Compose stack. Run from the repo root after
#   docker compose up --build --detach --wait
#
#   infra/deploy-check.sh                 # checks http://localhost:8080 and the containers
#   infra/deploy-check.sh --no-docker     # HTTP checks only (any deployment)
#   BASE_URL=https://example.org infra/deploy-check.sh --no-docker
#
# Complements the Playwright smoke test (which drives the UI) with what a browser
# test cannot see: headers, caching, upload limits at each layer, non-root
# containers, and data surviving a restart. Exits non-zero on the first failure.

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8080}"
CHECK_DOCKER=true
[[ "${1:-}" == "--no-docker" ]] && CHECK_DOCKER=false

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
SAMPLE_PDF="frontend/e2e/fixtures/sample-pattern.pdf"
PASS=0

ok()   { PASS=$((PASS + 1)); printf '  \033[32mok\033[0m   %s\n' "$1"; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$1" >&2; exit 1; }
check() { local name="$1"; shift; if "$@"; then ok "$name"; else fail "$name"; fi; }

# curl wrapper: prints "<status>" and saves headers/body for inspection.
request() {
  curl -sS -o "$TMP/body" -D "$TMP/headers" -w '%{http_code}' "$@"
}
header() { grep -i "^$1:" "$TMP/headers" | head -1 | cut -d' ' -f2- | tr -d '\r'; }
body_has() { grep -q -- "$1" "$TMP/body"; }

echo "Checking $BASE_URL"

echo "Routing"
check "API health through nginx" \
  test "$(request "$BASE_URL/api/v1/health")" = 200
check "health reports the database ok" body_has '"database":"ok"'
check "client-side route /patterns serves the app" \
  test "$(request "$BASE_URL/patterns")" = 200
check "  ...and it is the HTML shell" body_has '<div id="root">'
check "unknown API route returns the JSON error envelope" \
  test "$(request "$BASE_URL/api/v1/nope")" = 404
check "  ...with code not_found" body_has '"code":"not_found"'

echo "Headers and caching"
request "$BASE_URL/" >/dev/null
check "Content-Security-Policy set" test -n "$(header content-security-policy)"
check "X-Content-Type-Options: nosniff" test "$(header x-content-type-options)" = nosniff
check "X-Frame-Options: DENY" test "$(header x-frame-options)" = DENY
check "nginx version hidden" test "$(header server)" = nginx
check "index.html is never cached" grep -qi '^cache-control: no-cache' "$TMP/headers"
ASSET="$(grep -o '/assets/[^"]*\.js' "$TMP/body" | head -1)"
request "$BASE_URL$ASSET" >/dev/null
check "hashed assets are cached long-term" grep -qi '^cache-control: max-age=31536000' "$TMP/headers"

echo "Accounts and uploads"
USER_ID="deploy_$(date +%s)"
STATUS="$(request -H 'content-type: application/json' \
  -d "{\"username\":\"$USER_ID\",\"email\":\"$USER_ID@example.com\",\"password\":\"knit2purl2!\"}" \
  "$BASE_URL/api/v1/users")"
check "sign up returns 201" test "$STATUS" = 201
COOKIE="$(grep -i '^set-cookie: pc_session=' "$TMP/headers" | sed -E 's/^[^:]+: (pc_session=[^;]*).*/\1/I' | tr -d '\r')"
check "session cookie is HttpOnly" grep -qi '^set-cookie: pc_session=.*HttpOnly' "$TMP/headers"
check "session cookie is SameSite=Lax" grep -qi '^set-cookie: pc_session=.*SameSite=lax' "$TMP/headers"
if [[ "$CHECK_DOCKER" == true ]]; then
  check "session cookie is Secure (production setting)" \
    grep -qi '^set-cookie: pc_session=.*Secure' "$TMP/headers"
fi

check "upload a real PDF returns 201" test "$(request -H "cookie: $COOKIE" \
  -F "title=Deploy check $USER_ID" -F "file=@$SAMPLE_PDF;type=application/pdf" \
  "$BASE_URL/api/v1/patterns")" = 201

# Just over 100 MiB: nginx lets it through (101 MiB limit), the backend refuses it.
{ printf '%%PDF-1.7\n'; head -c $((100 * 1024 * 1024 + 4096)) /dev/zero; } > "$TMP/over-backend.pdf"
check "upload just over 100 MB is refused by the backend (413)" test "$(request -H "cookie: $COOKIE" \
  -F "title=Too big" -F "file=@$TMP/over-backend.pdf;type=application/pdf" \
  "$BASE_URL/api/v1/patterns")" = 413
check "  ...with the JSON envelope" body_has '"code":"file_too_large"'

# Well over: nginx refuses from the Content-Length header without reading the body.
head -c $((102 * 1024 * 1024)) /dev/zero > "$TMP/over-nginx.bin"
check "upload over 101 MB is refused by nginx (413)" test "$(request -H "cookie: $COOKIE" \
  -H 'content-type: application/octet-stream' --data-binary "@$TMP/over-nginx.bin" \
  "$BASE_URL/api/v1/patterns")" = 413
check "  ...also with the JSON envelope" body_has '"code":"file_too_large"'
rm -f "$TMP"/over-*

check "library lists exactly the one uploaded pattern" \
  test "$(request -H "cookie: $COOKIE" "$BASE_URL/api/v1/patterns")" = 200
check "  ...total is 1" body_has '"total":1'

if [[ "$CHECK_DOCKER" == true ]]; then
  echo "Containers"
  check "backend runs as non-root" test "$(docker compose exec -T backend id -u)" != 0
  check "frontend runs as non-root" test "$(docker compose exec -T frontend id -u)" != 0
  # For an unpublished port, `docker compose port` prints nothing, ":0", or
  # "invalid IP:0" depending on the Compose version. Host port 0 means unpublished.
  BACKEND_PORT="$(docker compose port backend 8000 2>/dev/null || true)"
  check "backend port 8000 is not published to the host" \
    test -z "$(grep -v ':0$' <<<"$BACKEND_PORT" || true)"
  check "both services report healthy" \
    test "$(docker compose ps --format '{{.Health}}' | grep -cx healthy)" = 2

  echo "Persistence"
  # The Codespaces override shares the backend network namespace. Restart its
  # owner first, then rejoin it from nginx; simultaneous restarts can race.
  docker compose restart backend >/dev/null 2>&1
  for _ in $(seq 1 30); do
    [[ "$(docker compose ps backend --format '{{.Health}}')" == healthy ]] && break
    sleep 2
  done
  docker compose restart frontend >/dev/null 2>&1
  for _ in $(seq 1 30); do
    [[ "$(docker compose ps --format '{{.Health}}' | grep -cx healthy)" == 2 ]] && break
    sleep 2
  done
  check "after a restart, she is still signed in and her pattern is still there" \
    test "$(request -H "cookie: $COOKIE" "$BASE_URL/api/v1/patterns")" = 200
  check "  ...total is still 1" body_has '"total":1'
fi

echo "All $PASS checks passed."
