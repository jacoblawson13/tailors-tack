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


## Backlog 4 — 2026-10-16

Implemented persisted tags on patterns and clips, whole-library title/designer/tag search, and exact clip-tag filtering across all active owned patterns. Pattern Designer Tags remain available during upload and in the detail editor. Clips can be tagged from the whiteboard or from All clips. Search results preserve filters across pagination and reload; cropped previews link to their source pattern. Migration 0011 preserves existing files, pattern tags, rectangles and whiteboard data.

| Acceptance | Implementation and regression evidence |
| --- | --- |
| AT-4.1 Pattern tags persist | Existing Designer Tags API/UI tests and `e2e/designer-tags.spec.ts`; new Backlog 4 E2E uploads and searches preset tags. |
| AT-4.2 Clip tags persist | `test_clip_tags_persist_on_create_edit_remove`, `Backlog4.test.tsx` edit/remount flow, and `e2e/backlog4.spec.ts` save/reload. |
| AT-4.3 Search title | Parameterized API and UI search tests; Backlog 4 E2E. |
| AT-4.4 Search designer | Same tests with designer queries and unrelated exclusion. |
| AT-4.5 Search tag | Search covers Designer Tags and clip tags; literal JSON-value API cases cover `%`, `_`, quotes, backslashes and brackets. |
| AT-4.6 Cross-pattern clip filter | API exact-match/pagination/AND-search test, UI 2-pattern filtering and paging, Backlog 4 E2E. |
| AT-4.7 Privacy | API tests for another owner’s live and deleted clips, pattern privacy, authentication; E2E uses a second isolated cookie jar. |

Additional checks reject blank and duplicate clip tags after whitespace trimming, keep rectangle coordinates unchanged, exclude deleted records, preserve filters while paging beyond 25 results, and migrate a pre-existing tagged pattern/clip without data loss. Backend supports SQLite and generates PostgreSQL JSON-array queries; PostgreSQL execution is not part of this SQLite deployment validation.

Validation status: local targeted API and UI checks passed; final full-suite and Docker/browser results are recorded below after integration validation. Browser smoke emulates an iPad with Chromium; no external production URL was supplied.

### Integrated verification

- Backend: Ruff lint/format and strict mypy passed; 479 tests passed with 99.07% coverage. Fresh migrations through 0011 and committed OpenAPI comparison passed.
- GitHub CI backend and frontend checks passed for implementation commit b607a10, including frontend lint, TypeScript, formatting, coverage and production build.
- Codespace Docker rebuild/start passed with both services healthy. All three iPad-sized Chromium tests passed: Backlog 4 (19.2 s), Designer Tags (7.0 s), and the full upload/PDF/clips/notes/drawing/authentication smoke flow (20.7 s).
- All 29 deployment checks passed, including restart persistence, private backend port, non-root containers, headers and upload limits. Existing persistent volumes were retained.
- Manual website check confirmed the yardage filter returns two clips from two different patterns and excludes the unrelated clip; source links and tag editors are available.
