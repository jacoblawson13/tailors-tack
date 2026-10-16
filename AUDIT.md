# Pattern Clipper application audit — 2026-10-15

## Scope and source

Audit branch: audit/designer-tags-2026-10-15. Combines the existing local Designer Tags implementation (7611029) with main (0d54b5c), including notes, drawing, and reading-position persistence. Designer Tags was merged into main through PR #18. No external production deployment was performed.

The application uses React, TypeScript, Vite, Tailwind, TanStack Query, and generated OpenAPI types. FastAPI/Pydantic, SQLAlchemy, Alembic, and SQLite support the API. nginx serves the built website and proxies same-origin API requests.

## Fixes

- Fetch every page of reusable Designer Tags, rather than silently omitting tags after the first 100. A UI regression test checks that the 101st tag is offered.
- Integrate the tag editor with the current pattern viewer without dropping reading-position, notes, or drawing behavior. Regenerate the combined API schema and TypeScript types.
- Resolve the competing migration 0007 definitions. Designer Tags now uses 0010 after main's migrations. Upgrades also recognize the old tags-only 0007 database, preserve its tags, and add the missing reading-position column. A migration regression test exercises that path.
- Add a browser test covering preset/custom upload tags, whitespace trimming, case-insensitive duplicate rejection, editing, reload persistence, and reuse.
- Provide docker-compose.codespaces.yml for the observed Codespaces inter-container bridge timeout. It shares the app network namespace without publishing the API; standard deployment configuration remains available.

## Verification

Backend: 458 tests passed, 99.04% coverage; Ruff lint/format and strict mypy passed. Includes API ownership, validation, pagination, migrations, PDF operations, notes, strokes, and existing library features.

Frontend audit verification: 231 tests passed with 93.89% coverage, and the production build passed. Follow-up on 2026-10-16: main commit 9b09978 passed all three CI jobs: backend lint/typecheck/tests, frontend lint/typecheck/tests/build, and Docker build/deployment checks/Playwright smoke tests.

Manual browser checks: account creation, preset selection, trimmed custom tags, and selected-tag chips worked through the private Codespaces development URL. Audit data was isolated from existing Docker volumes.

## Run in this Codespace

If switching from the standard stack, stop it first with docker compose down. Do not add --volumes: the existing data volumes must be preserved.

    docker compose -f docker-compose.yml -f docker-compose.codespaces.yml up --build -d --wait

Open forwarded port 8080. Ports should remain private. The standard stack is still started with docker compose up --build --wait on hosts with functioning Docker bridge networking.

## Limits

Codespaces initially served the site shell while API proxy requests timed out. Rebuilding/restarting containers and recreating the Compose network did not resolve that bridge behavior. The optional shared-namespace configuration addresses that environment separately; it is not a repair of the host's Docker firewall/network state.

No external production URL was supplied. Browser smoke tests emulate an iPad using Chromium; they do not establish native Safari/WebKit compatibility. Existing user data and the unrelated .github/agents folder were preserved.


## Additional integration fixes

Sign-out now navigates from the mutation hook so navigation still runs when authentication guards unmount the button. It also removes the saved-tag cache. A regression test signs in as a different account while its saved-tag request is delayed and verifies that the prior account's tags do not appear.

The deployment check restarts the backend before nginx, waiting for the namespace owner first. Health matching now requires the exact word healthy, rather than also accepting unhealthy.

Deployment: all 29 checks passed, including security headers, upload limits, non-root containers, private API port, and session/PDF persistence after restart. Targeted authentication and pattern-viewer tests: 48 passed.

## Documentation follow-up — 2026-10-16

README.md now reflects Tailors Tac branding and the complete application, with Designer Tags behavior, architecture, Codespaces startup, private port forwarding, and non-destructive database upgrades. CHANGELOG.md records the tag pagination, account-cache, router navigation, migration, and deployment-check fixes.
