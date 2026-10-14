# Changelog

## [Unreleased]

### Fixed
- Whiteboard: a clip no longer flashes back to its old size or spot for a moment after it is resized or moved.
- Whiteboard: a clip no longer keeps moving or resizing when the pointer passes over it after a release the browser missed.
- A viewer test that could fail on a slow machine: the fake scroll position is now reported to observers created after a scroll, as a real browser does.

### Added
- Notes in a sidebar (backlog item 5).
  - A Notes button in the PDF viewer opens a sidebar with the notes for the page she is reading. It follows her as she scrolls or jumps to a page. On narrow screens, such as an iPad held upright, it is a sheet along the bottom.
  - Add a note to the current page, edit its text, or delete it (asks first). Each note holds up to 2,000 characters, and line breaks are kept. While she writes, the sidebar stays on that note's page.
  - Loading, empty, failed-with-Try-again, and "first 100 of N" states. Everything works by keyboard; Escape cancels.
  - Backend: `/api/v1/patterns/{id}/notes` with list (`page_number`, `q`, `sort`, `page`, `page_size`), create, read, edit (`PATCH`, text only) and delete (soft); migration `0007` adds the `notes` table. Notes are hidden while their pattern is in Recently Deleted, come back with it, and are removed when it is deleted forever.
  - Tests for every endpoint, its errors, ownership, the page filter, search, sorting and paging; every state of the sidebar, following the page, adding, editing and deleting, both validation rules, and failed saves. The smoke test adds a note and finds it after a reload.
- Delete a pattern, with Recently Deleted.
  - Each pattern in the library has a Delete button, which asks first. A deleted pattern moves to Recently Deleted with its clips and whiteboard.
  - The Recently Deleted page (linked from the library) shows when each pattern was deleted and how many days it has left, with Restore and Delete forever. If its title has been used again since, Restore asks for a new title.
  - After 30 days a pattern leaves Recently Deleted, and a daily clean-up in the backend removes its row and PDF for good.
  - Backend: `DELETE /api/v1/patterns/{id}`, `GET /api/v1/patterns?deleted=true`, `POST .../restore` (optionally with a new title) and `POST .../delete-forever`. Migration `0006` adds `patterns.deleted_at` and limits the unique title rule to patterns in the library; Alembic now turns SQLite's foreign keys off while migrating so table rebuilds cannot cascade.
  - Tests for every endpoint, rule and transition, the 30-day cutoff, the clean-up, the migration keeping clips and whiteboards, and every state of the new page.
- Clips whiteboard (backlog item 3, Step 2).
  - The Clips view is now a board: each clip shows as its picture at real printed size (up to 720 pixels on a side), with its name on hover. Drag a clip to move it, or Tab to it and use the arrow keys. Clips stay where they are left, and the one moved last is on top.
  - Clicking a clip (or pressing Enter on it) outlines it and opens a panel with its name, page, Rename, Delete and Close.
  - Clips can be resized by dragging the round handle on their corner, or with + and − on the keyboard. They keep their shape, stay between 96 and 1,600 pixels on the longer side, and "Reset size" puts them back to printed size. The size is saved (migration `0005` adds `whiteboard_items.width`).
  - Clips never moved are packed into rows around arranged ones, so a new clip never covers an arranged one.
  - Backend: each pattern gets a "Clips" whiteboard (migration `0004` adds one for existing patterns); `GET /api/v1/patterns/{id}/whiteboards`, `GET .../whiteboards/{id}` with saved spots, and `PUT .../whiteboards/{id}/items/{clip_id}` to move a clip.
  - Tests for every endpoint and rule, sizing, resizing and its limits, row packing, dragging, opening and closing a clip's options, keyboard moves, a failed save, and the layout surviving a switch away and back; the smoke test drags a clip and finds it in place after a reload.
- Clips (backlog item 3, Step 1).
  - "Clip an area" tool in the viewer: drag a box over a page, give it an optional title, and save. Works with the keyboard too.
  - PDF / Clips switch. The Clips view shows each clip as a thumbnail drawn from the PDF, with its title and page, and Rename and Delete buttons.
  - Backend: `/api/v1/patterns/{id}/clips` with list (`q`, `sort`, `page`, `page_size`), create, read, rename (`PATCH`) and delete (soft); migration `0003` adds the `clips` table.
  - Tests for every endpoint and rule, each Clips view state, rename, delete, and making a clip by mouse and keyboard; the smoke test clips a page and checks its thumbnail is drawn.
- Zoom and page jump in the pattern viewer (backlog item 2, Step 2).
  - Zoom out, zoom in and "Fit width" buttons, from 50% to 300%. Pages redraw sharp at each level, and the page being read stays in view.
  - "Go to page" box. 0, a number past the last page, decimals, text and a blank box are refused with a message under the box, and the viewer stays where it was.
  - Tests for every zoom limit, a valid jump, and each kind of invalid page number; the smoke test zooms to 200% and checks the page was redrawn.
- Open a pattern (backlog item 2, Step 1): each title in the library opens a viewer at `/patterns/{id}` showing every page of the PDF in order, with a "Page n of N" counter.
  - PDF.js (`pdfjs-dist` 6.3.289, legacy build) draws the pages; only pages near the screen are drawn, to spare iPad memory.
  - Loading, error-with-retry, damaged-PDF and "Pattern not found" states. Another user's pattern is "not found".
  - The viewer's code loads only when a pattern is opened.
  - Tests: file endpoint refuses another user (404) and a signed-out visitor (401); the Playwright smoke test opens the uploaded PDF and checks its page was drawn.
- Revised acceptance tests for backlog items 1 to 6 replace the earlier draft.
- Deployment (Stage 5): multi-stage, non-root Docker images for both apps; Docker Compose with healthchecks and named volumes for the database and PDFs; nginx serving the app and proxying `/api`.
  - 100 MB upload limit enforced at nginx as well as the backend, with JSON error messages from both.
  - Security headers (Content-Security-Policy and others) and long-term caching for built assets.
  - Playwright smoke test of Story 1 at iPad size.
  - `infra/deploy-check.sh`: 29 checks covering headers, upload limits, cookies, non-root containers, and persistence across restarts.
  - CI `e2e` job: builds the stack, runs the deploy check and the smoke test.
- Frontend for Story 1 (Stage 4): sign-up, sign-in, sign-out, library (paged, newest first), and upload pages.
  - Typed API client generated from the backend schema (`openapi-fetch`).
  - Accessible forms: labelled inputs, errors tied with `aria-describedby`, focus moves to the first problem.
  - MSW fake of every endpoint; 52 tests covering each page's loading, empty, error-with-retry, and populated states.
- Patterns (Story 1, Stage 3, backend only): upload a PDF with a title and optional designer; list and read only your own patterns.
  - `POST /api/v1/patterns` (multipart), `GET /api/v1/patterns` (`q`, `sort`, `page`, `page_size`), `GET /api/v1/patterns/{id}`.
  - Duplicate titles refused (409, exact match, per user). Non-PDFs refused (422). Files over 100 MB refused (413).
  - PDFs stored on local disk under random names (`STORAGE_DIR`).
  - Migration `0002`: `patterns` table.
- Accounts (Story 1, Stage 2, backend only): sign up with username + email + password, sign in with either username or email, sign out.
  - `POST /api/v1/users`, `GET /api/v1/users/me`, `POST /api/v1/sessions`, `GET /api/v1/sessions/current`, `DELETE /api/v1/sessions/current`.
  - Argon2id password hashing (`pwdlib`), HttpOnly session cookie, server-side revocable sessions.
  - Migration `0001`: `users` and `user_sessions` tables.
  - Migration test that fails if models and migrations disagree.
- Stage 1 scaffold: FastAPI backend (uv, Ruff, mypy strict, pytest, Alembic) and React frontend (Vite 8, Tailwind v4, React Router, TanStack Query, Vitest, ESLint, Prettier).
- `GET /api/v1/health`, which checks the API and the database.
- Standard error envelope for every error, including unknown routes and validation failures.
- OpenAPI export script and generated TypeScript types, with CI drift checks.
- GitHub Actions CI: lint, typecheck, test, and build for both apps.
