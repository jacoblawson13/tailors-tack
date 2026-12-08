# Decisions

Every choice with a real alternative is recorded here, with the alternative and why it was not taken. Newest at the bottom of each section.

## Product owner answers (Story 1)

Recorded 2026-10-05, relayed by the team. Open follow-ups are listed at the end of this file.

| Question | Answer |
|---|---|
| Sign-up fields | Both a username and an email. Sign in with either one. (Clarified 2026-10-05.) |
| Password rules | Must include a letter, a number, and a special character. No minimum length, no maximum length. |
| Designer field | Optional |
| Duplicate titles | Not allowed. A duplicate is the same title, exact match (capitalization counts), regardless of designer. (Clarified 2026-10-05.) |
| Maximum PDF size | 100 MB |
| Session length | No automatic expiry. The user stays signed in until she signs out. |

## Product owner answers (devices, notes, clips)

Recorded 2026-10-09, relayed by Franklin. Answers are in the product owner's words where the wording matters. New follow-ups are added to the list at the end of this file. None of the six earlier follow-ups (Story 1) were answered in this round; they stay open.

| Question | Answer |
|---|---|
| How will she use the laptop and the iPad? | The laptop is for printing patterns. The iPad is for reading the instructions. |
| Account setup on first sign-in | "Name and email address. I don't think authentication would be necessary." See the team decision below: password authentication stays. |
| Notes on both devices? | Yes, because others may use only a laptop. |
| Drawing on the PDF (iPad) | Marking or drawing directly on the PDF "would be fantastic". |
| How typed notes appear | In a sidebar. |
| How clipping works | Like the clipping (snipping) tool on a laptop. |
| Managing clips | Rename, reorder, organize, and delete. Clips work as quick-look thumbnails; she does not use them while reading the full PDF. |
| Clip layout | A freeform "whiteboard" space, not a fixed list or sidebar. |
| PDF and clips at the same time? | No. She switches between the PDF and a separate clips view. |

**Follow-up answers, same day.** Franklin relayed short answers to some of the follow-ups below. Where the reply was a bare "yes", the question it answers is our reading of the order in which they were asked.

| Follow-up | Answer |
|---|---|
| 7. Name at sign-up | A separate display name, in addition to the existing username. |
| 9. Sidebar notes | "Yes": each note is tied to a page. Our reading; the clip-attachment part is still open. |
| 10. Drawing | Drawing works on both the laptop and the iPad. Drawings show when she prints ("yes"; our reading). Erase, colours and undo are still open. |
| 12. Organizing clips | "Everything is visually pleasing." She arranges clips freely on a whiteboard for looks, with no groups or folders. (Confirmed.) |
| 13. Whiteboard scope | Neither one per pattern nor one for the library: she can make as many whiteboards as she needs. |
| 15. Both devices at once | A pattern can be open on both devices at the same time. |

**Team decision: keep full password authentication.** The product owner said accounts need only a name and email and that authentication may not be necessary. Garrett's note on the same answer: "Add full authentication with password. We'll want it later." Stage 2 already built username or email plus password sign-in with server-side sessions, so this decision keeps what exists rather than adding new work. Alternative: drop passwords and identify users by name and email only. Not taken, because the team expects to need authentication later, and without it anyone who knows an email address could open that person's private library, which the acceptance tests (AT-1.5) forbid.

**Typed notes live in a sidebar, not pinned to a spot on the page.** This replaces the "pinned to a page" wording in backlog item 5 and the placement checks in AT-5.1, AT-5.2 and AT-5.3 ("a note marker appears at the selected spot", "stays beside the same instruction landmark"). Those acceptance tests need rewriting before item 5 is built. Whether a sidebar note is still tied to a page or step is a follow-up below.

**Notes are available on both devices.** This answers half of acceptance-test decision 5 ("must users create and edit notes on iPad as well as desktop?"). We read "available" as create, edit and delete on both, since a laptop-only user would otherwise have no way to make notes. That reading is an inference and is listed as a follow-up.

**Drawing on the PDF is a new feature, not in backlog items 1 to 6.** It needs a backlog item and acceptance tests. How it is stored (as a layer over the page, keeping the uploaded PDF unchanged, or written into the PDF) is a design choice for when the item is built; the product owner questions it raises are listed below.

**Clips are made by dragging a rectangle, like a laptop snipping tool.** This matches AT-3.1 ("drag a box around the yardage region"). Freeform (lasso) snips are not assumed.

**Clips are shown on a freeform whiteboard in their own view.** The user switches between the PDF and the clips view; they are never on screen together. Reordering and organizing are new beyond AT-3.4, which covers only rename and delete. AT-3.1 to AT-3.3 refer to clips appearing on the "pattern card"; that wording should change to the whiteboard view once its scope (per pattern or whole library) is settled.

**Printing happens on the laptop.** No backlog item covers printing. The `GET /api/v1/patterns/{id}/file` endpoint already serves the PDF, so the browser's own print may be enough; whether she means printing the whole PDF, chosen pages, or clips is a follow-up.

## Stage 1: scaffold

**Python 3.14 pinned in `.python-version`, `requires-python = ">=3.13"`.** The constitution names 3.14 with 3.13 as the floor. uv installs 3.14 automatically, locally and in CI. Alternative: pin 3.13 everywhere. Not taken, because 3.14 is the stated target.

**Settings read from `os.environ` into a frozen dataclass, not `pydantic-settings`.** `pydantic-settings` is a separate package and is not on the stack list. Alternative: add it (it gives typed parsing and `.env` loading). Not taken without approval. Two string settings do not need it. Revisit if config grows.

**`.env` is loaded by `uv run --env-file .env`, not by the app.** *Fixed in Stage 2:* the Stage 1 README said to copy `.env` but nothing read it. Alternative: add `python-dotenv`. Not taken, because uv already does this without a new dependency. Docker Compose will use its own `env_file`.

**Library majors pinned to the constitution, even where newer majors exist.** As of 2026-10-05 npm's latest are Vitest 5, TypeScript 7, ESLint 10, and MSW 3. The constitution names Vitest 4, TypeScript 5.x, ESLint 9, and MSW v2, so those are installed (4.1.11, 5.9.3, 9.39.5, 2.15.0). npm marks ESLint 9 as deprecated. **Flag for the instructor:** the course may want to move to ESLint 10; we will not do it without a decision.

**Node 24 in CI via `.nvmrc`; `engines.node >= 24`.** The AI pairing environment only had Node 22, so local verification ran on Node 22 (Vite 8 supports `>=22.12`). CI is the source of truth.

**pnpm 10.28.0 pinned via `packageManager`.** pnpm 12 exists. 10.28.0 is what the lockfile was produced and verified with. Upgrading pnpm is out of scope.

**Supporting dev tools added under the existing stack entries.** These are not separate frameworks, but the team should approve them:
- `@vitejs/plugin-react`: Vite's React plugin. Vite cannot compile React JSX/refresh without it.
- `typescript-eslint`, `@eslint/js`, `globals`, `eslint-plugin-react-hooks`, `eslint-config-prettier`: the standard pieces of an ESLint 9 flat config for React + TypeScript + Prettier.
- `@testing-library/user-event`, `@testing-library/jest-dom`, `@testing-library/dom`: required by the testing standard (userEvent-driven flows, `toBeVisible` assertions).
- `@types/react`, `@types/react-dom`, `@types/node@24`: type definitions.
- **Proposed, not added:** `eslint-plugin-jsx-a11y`, which lints for missing labels and keyboard traps and would back up the accessibility floor automatically.

**OpenAPI schema exported to a committed file (`frontend/src/api/openapi.json`) by a script, not fetched from a running server.** Types are generated from that file with `openapi-typescript`. CI re-exports the schema and regenerates the types, and fails if either differs from what is committed. Alternative: generate from `http://localhost:8000/openapi.json`. Not taken, because CI would need to boot the server, and a committed schema makes API changes visible in code review.

**No typed API client file yet.** `openapi-fetch` and `src/api/client.ts` arrive in Stage 4 with the first page that calls the API. Adding it now would mean either untested code or a test written only to execute its lines.

**Error envelope applied to framework errors too.** Unknown routes (404), wrong methods (405), and schema failures (422) all return `{"code", "detail"}`, not FastAPI's default `{"detail": ...}`. Alternative: only wrap our own domain errors. Not taken, because the constitution says *every* error uses the envelope, and the frontend should parse one shape.

**Exception handlers tested through a small throwaway FastAPI app.** No real endpoint raises `NotFoundError` or `BusinessRuleError` yet, so the test mounts routes that do. These tests stay after real endpoints exist, because they pin the mapping table itself.

**SQLite: foreign keys switched on per connection; Alembic in batch mode.** SQLite ignores foreign keys by default and cannot ALTER most columns in place. Both settings are harmless on PostgreSQL.

**Alembic reads `DATABASE_URL` through app settings, not `alembic.ini`.** One source of truth, so migrations cannot target a different database than the app.

**Ruff rules: E, W, F, I, B, UP, SIM, N, S.** `UP` catches outdated syntax, and `S` (bandit) catches common security mistakes, both relevant for an auth feature. `assert` is allowed in tests only.

**Frontend coverage threshold is lines only, at 80%.** This matches the constitution's floor exactly. Branch thresholds on a tiny codebase fail on noise and push teams toward junk tests.

## Stage 2: backend accounts

**Approved by the team 2026-10-05:** `pwdlib[argon2]` for password hashing; opaque session tokens in an HttpOnly cookie backed by a `user_sessions` table, not JWTs.

**Endpoints.**
- `POST /api/v1/users` signs up. Returns 201, `Location: /api/v1/users/me`, and signs the new user in.
- `GET /api/v1/users/me` returns the signed-in user.
- `POST /api/v1/sessions` signs in. Returns 201 and `Location: /api/v1/sessions/current`.
- `GET /api/v1/sessions/current` returns this browser's session.
- `DELETE /api/v1/sessions/current` signs out. Returns 204.

Sessions are a resource: signing in creates one, and signing out removes it. Alternative: verb routes like `/auth/login`. Not taken, because the constitution requires plural-noun resources.

**Sign-up also signs the user in.** Alternative: make her sign in right after signing up. Not taken, because it adds a step and no security. **Confirm with the product owner** if the team is unsure.

**Sign-in tells username from email by the `@`.** Usernames cannot contain `@`, so one "Username or email" field is never ambiguous. Alternative: two separate fields on the sign-in form. Not taken, because one field is the common pattern.

**Wrong password and unknown account give the same 401 `invalid_credentials`, in the same time.** For an unknown account the service still runs one Argon2 hash, so response timing does not reveal who has an account. Measured against the real server: 0.153 s versus 0.153 s. Sign-up still says `username_taken` or `email_taken` (409), because she needs to know why sign-up failed. That does reveal which accounts exist; that trade-off is normal for sign-up forms.

**401 for "not signed in" and "wrong credentials".** The constitution's status list does not mention 401, but it is the HTTP status for missing or invalid authentication, and none of the listed codes fits. `AuthenticationError` in the domain layer maps to it.

**Session tokens are stored as SHA-256 digests.** The raw token exists only in her browser's cookie. Someone who copies the database cannot use it to sign in. SHA-256, not Argon2, is correct here: the token is 256 random bits and cannot be guessed, so slow hashing would only waste time.

**Sign-out soft-deletes: it sets `revoked_at` instead of deleting the row.** This follows the constitution's soft-delete rule, and keeps a record of past sign-ins. Whether a session is active is derived from `revoked_at` and never stored separately. The URL is `DELETE /sessions/current` (not `POST .../revoke`), because to the client, signing out removes its session.

**Signing out when already signed out returns 204, not 401.** The goal (not signed in) is met either way, and an error would only confuse a double-tap on the iPad.

**Each sign-in is its own session.** She can be signed in on the iPad and a laptop at once. Signing out on one does not sign out the other.

**Sessions never expire on the server (product owner requirement). The cookie lasts 400 days.** Chrome refuses cookie lifetimes over 400 days. So if she doesn't sign in for 400 days on a device, the browser drops the cookie and she has to sign in again. Alternative: renew the cookie on every visit, so it only expires after 400 days of *not using the app*. Not done yet. It is a small change if the product owner wants it.

**Cookie flags: `HttpOnly`, `SameSite=Lax`, `Secure` unless `SESSION_COOKIE_SECURE=false`.** `HttpOnly` stops JavaScript (and so XSS) from reading the token. `SameSite=Lax` stops other sites from sending her cookie on POST and DELETE requests, which blocks CSRF. This works because nginx will serve the frontend and API from one origin. `Secure` defaults on, and `.env.example` turns it off for plain-HTTP local development.

**Password rule details.** "Letter" and "number" accept any Unicode letter or digit, so "Ünïcødé9§" passes. A "special character" is anything that is not a letter, a number, or whitespace, so a space does not count. Password rules are checked in the request schema, so breaking one is a 422 (the request was malformed), not a 409. The error names every missing rule at once.

**No password length cap, as the product owner asked. This is technically safe.** Argon2 first condenses any password through a fast BLAKE2b hash, so a very long password costs barely more to hash. Stage 5's nginx limit on request size also caps it. A 5,000-character password is in the test suite.

**Username rules: 3–30 characters, letters, numbers, `_`, `.`, `-`. Unique ignoring case; displayed as typed.** Disallowing `@` is technically required (see above). **The length limits and allowed characters are our guess. Confirm with the product owner.**

**Email is checked loosely (something@something.something) and stored lowercased.** Real validation needs the `email-validator` package, which is not in the stack. We do not send email, so a typo costs her nothing yet. Revisit if password reset by email is ever in scope.

**Case-insensitive username uniqueness is enforced by a unique index on `lower(username)`.** The service checks first and gives a friendly 409. The index is the backstop if two sign-ups with the same name arrive at the same instant; that rare race currently becomes a 500 instead of a 409. Alternative: catch `IntegrityError` in the repository and translate it. Not done, because it is unlikely for a single-user app; noted for later.

**Constraint naming convention on `Base.metadata`.** Every index and constraint gets a predictable name. SQLite migrations can only change constraints that have names, and this has to be in place before the first migration.

**`UTCDateTime` column type.** SQLite drops timezones, so this type reattaches UTC when reading, and refuses to store a timestamp with no timezone. Every `_at` field comes back as UTC (`...Z` in JSON).

**The first migration was autogenerated, then corrected by hand.** Autogenerate missed the `lower(username)` index and referenced a type it never imported. `tests/test_migrations.py` now checks that migrating an empty database gives exactly the models' schema, that the case-insensitive index works, and that downgrade works. CI catches a forgotten migration.

**Tests use Argon2 with tiny cost settings.** Real Argon2 settings take about 0.15 s per hash. Tests inject a cheap `Argon2Hasher`, still real Argon2id, through the `get_password_hasher` dependency. The suite runs in about 1 s.

**pytest treats warnings as errors.** An unexpected warning is a bug nobody has looked at yet.

## Stage 3: backend patterns

**Approved by the team 2026-10-05:** `python-multipart`; PDFs stored on local disk (a Docker named volume in production).

**Endpoints.**
- `POST /api/v1/patterns` uploads a PDF. It is a multipart form with `title`, optional `designer`, and `file`. Returns 201 and `Location: /api/v1/patterns/{id}`.
- `GET /api/v1/patterns` lists her patterns, with `q`, `sort`, `page`, and `page_size`, in the standard envelope.
- `GET /api/v1/patterns/{id}` returns one pattern. It exists so the `Location` header points somewhere real.

There is no endpoint to open or download the PDF itself yet. Story 1 asks to upload and to *see the list*, not to view files. **Ask the product owner** whether viewing belongs in Story 1 or a later story. It is about 15 lines and one test file.

**Ownership is enforced in the repository, not the router.** Every `PatternRepository` method requires `owner_id`, and there is no method that reads a pattern without one. Another user's pattern returns 404 `pattern_not_found`, the same as one that does not exist, so ids reveal nothing. Tested at the repository, service, and API levels.

**Duplicate titles: exact, case-sensitive, per user.** "Chloe" and "chloe" can both exist. Two different users can each have "Chloe". The service checks first and returns 409 `duplicate_title`. A unique constraint on `(owner_id, title)` is the backstop. If two uploads race past the check, the database refuses the second, and the service deletes its already-saved file so no orphan uses storage (tested).

**Titles are trimmed of leading and trailing spaces before the duplicate check.** "Chloe " and "Chloe" are therefore the same title. Spaces at the ends are almost always accidental, and invisible in a list. **Confirm with the product owner**, since she asked for exact matching.

**Title: required, 1–200 characters. Designer: optional, up to 200; a blank box means none.** The 200-character limit is our guess. **Confirm with the product owner.**

**100 MB means 100 × 1024 × 1024 bytes (104,857,600).** That is how Finder, Files, and Windows usually report sizes, so a file her iPad shows as "100 MB" will fit. Exactly 100 MiB is accepted, and one byte more is refused with 413 `file_too_large`. Both were verified against the real server.

**Too large is 413, not-a-PDF is 422.** Neither is a business rule (409). 413 is HTTP's specific status for an oversized body, and nginx will return 413 for the same thing in Stage 5, so the frontend handles one code. Not-a-PDF means the request content is unusable, which is a 422. Both use the standard error envelope (`InvalidContentError` → 422, `TooLargeError` → 413).

**"Is it a PDF?" means `%PDF-` appears in the first 1,024 bytes.** That is how PDF readers decide, and some tools write a few bytes before it. The file name and the browser's `Content-Type` are ignored, because both are easy to fake. This does not prove the PDF is undamaged. A corrupt or password-protected PDF with a valid header is accepted. Deeper checks would need a PDF library, which is not in the stack.

**Checks run cheapest-first: duplicate title, then the PDF header, then streaming to disk.** A refused upload never writes a file. Files are copied in 1 MiB chunks to a `.partial` file, and renamed only when complete. A too-large or failed upload deletes its partial file (tested), so a half-written file is never visible.

**Stored file names are random 32-hex-character keys, not her file names.** A name like `../../etc/passwd` can never touch the disk. Her original file name is kept (last path segment only, max 255 characters) for display. Files sit in `<STORAGE_DIR>/<first 2 chars>/<key>.pdf` so no single folder grows huge.

**Storage cost.** About 1 MB of disk per MB of PDF, with no per-request fees. Her three sample files total 8 MB. A library of 500 patterns at an average of 5 MB is about 2.5 GB, which fits comfortably on any small server's disk. Trade-off: the team must back up the Docker volume. Moving to S3-compatible storage later only means writing a second `FileStore` class; the service does not change.

**Known limit before Stage 5: the server receives the whole upload before checking its size.** `python-multipart` spools the full body to a temp file before our code runs. So someone could send a 5 GB request and use 5 GB of temp disk, briefly. nginx's `client_max_body_size` in Stage 5 will stop oversized requests before they reach the app. Until then, do not expose uvicorn directly to the internet.

**Sorting: `title`, `designer`, `created_at`, each ascending or descending (leading `-`). Default `-created_at`, newest first.** Title and designer sorts ignore capitalization, the way people read lists. Patterns with no designer go last in both directions. `id` breaks ties so page boundaries never shift. Anything not on the whitelist is a 422.

**Search (`q`): case-insensitive "contains" over title and designer.** `%` and `_` in her search are literal text, so "50% wool" finds "50% wool", not everything. Search is required by the cross-project conventions even though the search *story* comes later; that story's tags and clip filters are not built.

**No separate index on `patterns.owner_id`.** The `(owner_id, title)` unique index starts with `owner_id`, so it already serves every "my patterns" query. A second index would only slow down writes.

**Constraint naming convention now uses every column (`column_0_N_name`).** Autogenerate named the `(owner_id, title)` constraint `uq_patterns_owner_id`, which hides that it covers two columns. Existing single-column names are unchanged; the migration test confirms this.

**Upload form fields are separate parameters, not a Pydantic form model.** FastAPI nests a form model under its own key when the same form also has a file part, so uploads failed with "body.fields: Field required". The validation rules live in shared types (`Title`, `Designer`) in `app/schemas/pattern.py` instead.

**Tested with the product owner's real files:**

| File | Size | Result |
|---|---|---|
| Sarah Sweater (A4/Letter) | 0.4 MB | uploaded |
| Chloe | 2.1 MB | uploaded, stored byte-identical |
| Sarah Sweater instructions | 5.7 MB | uploaded |
| Team brief | 9.5 MB | uploaded |
| Exactly 100 MiB | 100 MB | uploaded |
| 100 MiB + 9 bytes | 100 MB | 413 |
| 1 MB of random bytes named `.pdf` | 1 MB | 422 |

## Stage 4: frontend

**Pages.**

| Page | Purpose |
|---|---|
| `/sign-in` | Username or email, plus password |
| `/sign-up` | Create an account |
| `/patterns` | Her library, newest first, 25 per page |
| `/patterns/new` | Upload a pattern |

`/` goes to the library. Library pages need a signed-in user; anyone else is sent to sign in, then returned to the page they wanted. Sign-in and sign-up send an already-signed-in user to the library.

**Who is signed in is a TanStack Query query (`GET /users/me`), not React context or a state library.** A 401 from `/users/me` means "nobody", which is a normal answer, not an error. If *any* request later returns 401 `not_authenticated` (she signed out on her laptop, say), a global query-cache handler marks her signed out and the route guard sends her to sign in. Alternative: an auth React context. Not taken, because the signed-in user is server state, and the constitution says TanStack Query owns server state.

**After sign-in, the "already signed in" guard does the redirect.** Successful sign-in updates the cached user, and the guard on the sign-in page sends her to where she was headed. Navigating from the form as well raced with the guard; tests caught it sending her to the library instead of the upload page she had asked for.

**Client-side validation mirrors the backend's rules and wording, but the backend stays the authority.**
- Messages appear on submit, not while typing, which is less noisy on an iPad keyboard.
- Each message is tied to its input with `aria-describedby`. The input gets `aria-invalid`, and focus moves to the first invalid field.
- Each message starts with a hidden "Error:" for screen readers and a visible ⚠, so meaning never depends on red alone.

**Server errors go next to the field they are about.** `username_taken` goes to Username, `email_taken` to Email, `duplicate_title` to Title, and `not_a_pdf` and `file_too_large` to the file input. Anything else, including "can't reach the server", shows as one alert at the top of the form.

**Focus after an error happens in an effect, after React renders.** Focusing immediately worked for errors found when she submits, but not for errors that come back from the server later. The browser walkthrough caught this; both cases are now tested.

**The upload shows "Uploading…", not a progress bar.** `fetch` cannot report upload progress. A progress bar would need `XMLHttpRequest`, outside the generated typed client. The button is disabled during upload, so a double-tap cannot send the file twice. **Ask the product owner** whether a percentage matters for her largest files.

**No search box or sort controls yet.** The API supports them for the cross-project convention, but they belong to the search story. Paging is included because without it she could not see pattern 26.

**`fetch` is looked up on every call, not captured once.** openapi-fetch keeps the `fetch` that existed when the client module loaded, which bypasses MSW in tests (every test failed this way at first). `fetch: (r) => globalThis.fetch(r)` behaves identically in browsers.

**Tests use Node's `FormData`, `File`, and `Blob` instead of jsdom's.** Vitest's jsdom environment mixes jsdom's `FormData` with Node's `fetch`, and Node cannot send jsdom's `FormData`. Real browsers do not have this split. `test_setup.ts` swaps in Node's versions. Alternative: the `happy-dom` environment. Not taken, because it is outside the stack.

**Separate `tsconfig.test.json`.** Tests need Node types (for the swap above). App code does not get them, so a stray `node:` import in a page is a type error.

**`FormEvent` replaced by `SubmitEvent`.** `@types/react` 19.3 marks `FormEvent` deprecated; lint caught it. Suggest adding it to the constitution's "deprecated patterns" list.

**One flaky test found and fixed.** After an upload, the "Added" message and the library's "Loading…" message can both be on screen for a moment. The test asked for "the" status message and sometimes got the wrong one. It now finds its message by text. 10 consecutive full runs passed afterwards.

**Checked in a real browser at iPad size (820×1180) against the real backend.** Sign-up, uploading the three real PDFs, the duplicate-title error with focus, sign-out, sign-in by email, and a second account seeing an empty library all worked. Keyboard Tab order goes through the header links and buttons, then the main action. These checks become the Playwright smoke test in Stage 5.

## Stage 5: Docker, nginx, smoke test, deploy check

**What was verified, and how.** The AI pairing environment had Docker, but Docker Hub was blocked, so **the images themselves have not been built yet.** The first CI run (the new `e2e` job) is the real build. What *was* verified here:
- `docker compose config` accepts the Compose file.
- Real nginx (1.24, from Ubuntu; the image uses 1.29) ran our exact `nginx.conf` (`nginx -t` passes) in front of:
  - the backend, installed with production dependencies only, running as a non-root user with the container's exact start command and `SESSION_COOKIE_SECURE=true`;
  - the production frontend build.
- Against that stack, all 22 HTTP checks in `infra/deploy-check.sh --no-docker` and the Playwright smoke test passed. A PDF of exactly 100 MiB uploaded through nginx in 0.35 s.
- The backend ran on Python 3.13 in that rehearsal (the image uses 3.14), because the only 3.14 install was in a folder the non-root user could not read.

**Not yet verified:** the Dockerfiles build; the image tags exist (`python:3.14-slim`, `node:24-slim`, `nginxinc/nginx-unprivileged:1.29-alpine`, `ghcr.io/astral-sh/uv:0.11`); and the Docker-only checks (non-root `id -u`, unpublished backend port, data surviving `docker compose restart`). All of these run in CI.

**Build contexts are the app folders, so each app's `.dockerignore` applies.** Dockerfiles live in `infra/docker/` as the layout requires. `nginx.conf` reaches the frontend image through a named build context (`additional_contexts: infra`) instead of widening the context to the whole repo. Alternative: mount `nginx.conf` at runtime. Not taken, because the image should be complete on its own.

**Backend image.** uv installs locked production dependencies in a builder stage; the runtime stage copies only the virtual environment and the code. No compilers, uv, tests, or dev tools ship. It runs as uid 1001. Migrations run on start (`alembic upgrade head && exec uvicorn …`). That is safe with one backend container; with several, migrations should move to a separate one-off step.

**Frontend image: `nginxinc/nginx-unprivileged`.** This is NGINX's official image that runs as a non-root user and listens on 8080. Alternative: the standard `nginx` image, whose main process runs as root. Not taken, because the constitution requires non-root containers.

**Two named volumes: `sqlite-data` and `pattern-pdfs`.** They can be backed up and sized separately. The PDFs are the large, valuable part.

**Only nginx is published (port 8080). The backend has no host port.** So uvicorn can safely trust `X-Forwarded-*` headers from anyone: only nginx can reach it.

**Upload limits at two layers.**

| Upload size | Who refuses it | Response |
|---|---|---|
| 100 MiB or less | nobody | 201 |
| Up to 101 MiB | backend | 413 `file_too_large` |
| Over 101 MiB | nginx, from the `Content-Length` header, without reading the body | 413, same JSON message |

nginx allows 1 MiB extra so a file of exactly 100 MiB still fits inside its multipart wrapper; verified. **This closes the Stage 3 gap** where the backend received an entire oversized upload before refusing it.

**`proxy_request_buffering off`.** nginx streams uploads to the backend instead of first writing up to 100 MB to its own temp disk. Timeouts are 300 s, because a 100 MB upload over slow Wi-Fi takes minutes.

**nginx's own errors use the API's error envelope.** 413 becomes `file_too_large`, and 502, 503, and 504 become `service_unavailable` ("Pattern Clipper is restarting…"). Without this, the frontend would get nginx's HTML error page. Verified with the backend stopped.

**Security headers.**
- A strict Content-Security-Policy (`'self'` only). The build was checked: no inline scripts or styles, so nothing is blocked.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.
- `server_tokens off`, which hides the nginx version.

**Caching.** Hashed `/assets/*` files are cached for a year. `index.html` is never cached, so a new deploy reaches her iPad on the next visit.

**Secure cookies stay on in Compose (`SESSION_COOKIE_SECURE=true`).** Browsers accept Secure cookies on `http://localhost`, so local Docker works. Testing from a real iPad over plain HTTP on the same Wi-Fi needs `SESSION_COOKIE_SECURE=false` in `.env`. A real deployment needs HTTPS in front of nginx: a hosting platform's TLS, or a reverse proxy such as Caddy. **Choosing a host is a team decision not yet made.**

**PostgreSQL is a commented-out `db` service.** Switching also needs the `psycopg` driver, which is a new dependency, so it is listed as a step to ask about, not installed.

**Playwright: one happy-path test, at iPad size, in Chromium.** It signs up, uploads a real (tiny, generated) PDF, sees it, signs out, and signs back in by email. It uses a unique username per run, so it can run against a stack that already has data. WebKit (Safari's engine) would be closer to her iPad, but CI and the course environment install Chromium. Adding WebKit later is one line in `playwright.config.ts`.

**`infra/deploy-check.sh` covers what a browser test cannot see.** It checks headers, caching, both upload limits, cookie flags, non-root containers, that the backend port is not published, both healthchecks, and that sign-in and patterns survive a container restart. It runs in CI after `docker compose up --wait`, and anyone can run it on their machine.

**CI gains an `e2e` job** after the lint and test jobs. It builds the stack, runs the deploy check and the Playwright test, uploads the Playwright report and container logs on failure, and always tears the stack down.

## Backlog item 2, Step 1: open a pattern and see its pages

**Approved by the team 2026-10-09 (Jacob):** `pdfjs-dist` (Mozilla PDF.js, Apache-2.0) in the frontend. It is outside the locked stack, so it was asked for first.

**Why PDF.js, and the alternatives.**

| Option | Why not |
|---|---|
| The browser's own viewer in an iframe (what `GET /patterns/{id}/file` was built for) | The app gets no page count, no page jump, and no page coordinates, which clips, notes and resume all need. nginx also sends `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every response, so the iframe would be refused once deployed. |
| `react-pdf` | A second library tied to PDF.js versions; the constitution prefers building components. |
| Server-side page images (PyMuPDF, poppler) | PyMuPDF is AGPL; poppler adds system packages; stored images cost disk; zoom gets blurry. |

**Version 6.3.289, pinned exactly.** 6.4.299 was six days old on 2026-10-09; we take a release that has been out for over a month. Upgrades are a deliberate change, not a side effect of `pnpm install`.

**The "legacy" build, not the standard one.** The standard build uses `Map.prototype.getOrInsertComputed`, which current Chromium does not have: our own browser check crashed with "getOrInsertComputed is not a function". Safari on an iPad that is a few versions behind would be worse. The legacy build ships the missing pieces. Cost: about 57 KB more JavaScript, loaded only on the viewer page.

**Everything PDF.js touches lives in `src/lib/pdf.ts`.** Pages use three small interfaces (`PdfDocument`, `PdfPage`, `RenderTask`). Tests swap the module for `src/test/fakePdf.ts`, because jsdom has no canvas. That fakes a dependency, not the code under test. The Playwright smoke test is the one test that proves real drawing.

**The PDF is fetched through the typed API client and TanStack Query, as a `Blob`; PDF.js opens it in an effect.** This keeps the 401 and 404 handling every other request has, and MSW can fake it. Opening and freeing a PDF.js document is synchronizing with an outside system, which is what effects are for; it is not a fetch. The query uses `gcTime: 0` so a 100 MB PDF leaves memory when she leaves the pattern, and `staleTime: Infinity` so it is never downloaded twice while she reads. Alternative: let PDF.js download the file itself with HTTP Range requests, which shows page 1 of a large file sooner. Not done yet; revisit with the large-file acceptance test once the product owner names a file and a time limit.

**Only pages near the screen are drawn.** Each page is a `<figure>` holding a `<canvas>`. A page is drawn when it comes within one screen of being visible, and its canvas is shrunk to nothing when it leaves. A drawn iPad-width page is about 15 MB of pixels, so 40 drawn pages would be 600 MB. Checked in Chromium with a 40-page PDF: with page 20 on screen, only pages 18 to 22 were drawn. Pages are drawn at the screen's pixel density (2x on an iPad) but capped at 16 million pixels, Safari's canvas limit.

**"Page n of N" follows the page crossing the middle of the screen.** Uses `IntersectionObserver` with the window shrunk to a line across its middle. While the gap between two pages is on that line, the counter keeps its last value. Reading position (item 6) will reuse this.

**No Content-Security-Policy change.** PDF.js 6 can use WebAssembly for some image formats, which our CSP does not allow. We set `useWasm: false`, so it uses its plain JavaScript decoders. Its font, character-map and decoder files are served from `/pdfjs/` on our own origin: a small plugin in `vite.config.ts` serves them in development and copies them into `dist/` (4 MB, fetched only when a PDF needs them). Verified through real nginx (1.24) running our `nginx.conf` in front of the production build: no CSP errors, and a PDF using a non-embedded font (Helvetica) drew its text.

**nginx serves `.mjs` files as JavaScript.** PDF.js's worker is built as `pdf.worker.min-<hash>.mjs`. nginx's built-in type list maps `.js` but not `.mjs`, so it went out as `application/octet-stream`; with `nosniff`, browsers refused to run it and no PDF opened. CI's first run caught this; a local check against Vite's preview server had not, because Vite knows `.mjs`. A nested `location ~ \.mjs$` under `/assets/` sets `text/javascript` and keeps the year-long caching. Alternative: rename the worker to `.js` in the Vite build. Not taken, because the server should serve any module script correctly.

**The viewer page loads on first use** (React Router `lazy`). PDF.js is over half the app's JavaScript; the sign-in and library pages no longer download it. Main bundle: 373 KB (117 KB gzipped); viewer: 493 KB (150 KB gzipped); worker: 1.3 MB.

**Another user's pattern says "Pattern not found",** the same as an id that does not exist, matching the API's 404. Addresses like `/patterns/abc` or `/patterns/0` say the same.

**The iframe headers on `GET /patterns/{id}/file` stay for now.** They no longer matter, since PDF.js fetches the file with an ordinary request. Removing them is outside this step.

**`@napi-rs/canvas` appears in the lockfile.** It is an optional dependency PDF.js uses only when run in Node, never in the browser. pnpm records it for every platform but only downloads the one matching the machine.

**Known limits of this step:** no zoom and no page jump yet (Step 2). Resizing the window stretches drawn pages instead of redrawing them sharp; Step 2's zoom will redraw. Page content is not readable by screen readers (no text layer); each page is announced as "Page n of N".

**Acceptance tests.** Jacob confirmed 2026-10-09 that the revised draft is the official version. It replaces the older file at the repo root, with two stray "Pasted markdown" fragments removed.

## Backlog item 2, Step 2: zoom, jump to a page, invalid page numbers

**Plan approved by the team 2026-10-09 (Jacob).** Covers AT-2.3 (zoom and scroll), AT-2.4 (jump to a page) and AT-2.5 (reject an invalid page number). Frontend only, no new dependencies.

**Zoom is buttons: "−", "+" and "Fit width", with the level shown.** 100% means the page fits the reading column, which is how every pattern opens. Alternative: 100% as the printed size (1 PDF point = 1/72 inch), as desktop PDF readers do. Not taken because the column, not the paper, is what she reads in; "Fit width" is one tap back.

**Levels: 50%, 75%, 100%, 125%, 150%, 200%, 250%, 300%.** 300% is the top because past it Safari's canvas limit (16 million pixels, see Step 1) makes an iPad draw the page at lower pixel density, so further zoom would only magnify blur. Even at 300% on an iPad the density drops a little, from 2x to about 1.5x. Checked in Chromium at iPad size.

**Each zoom level redraws the page at the new size.** Stretching the old drawing with CSS would be instant but blurry, which fails "remains readable". Only the pages near the screen are redrawn, as before.

**Zooming keeps her on the page she was reading.** Every page's height changes, so without help the scroll position would land in another page. Before the browser paints the new zoom level, the viewer scrolls the current page back into view.

**Pages wider than the column scroll sideways inside the viewer**, not the whole window, so the toolbar and header stay put.

**Pinch-to-zoom on the iPad is Safari's own.** It still works, but it magnifies the drawn pixels, so text gets soft. A custom pinch gesture that redraws sharp is a separate piece of work; added as a question for the product owner.

**"Go to page" is a text box with `inputMode="numeric"`, not `type="number"`.** A number input silently drops letters in most browsers, so typing "abc" would do nothing with no message, which fails AT-2.5's "visible feedback". The numeric input mode still brings up the number keypad on the iPad.

**Rules and messages for the page box** (`validatePageNumber` in `src/lib/validation.ts`):

| Typed | Message |
|---|---|
| Nothing | "Enter a page number. Enter a number from 1 to N." |
| Letters, decimals, negative numbers | "Page numbers are whole numbers. Enter a number from 1 to N." |
| 0 or more than N | "This pattern has N pages. Enter a number from 1 to N." |
| Anything but 1, in a one-page pattern | "This pattern has only 1 page." |

The message is tied to the box with `aria-describedby` and `aria-invalid`, starts with a hidden "Error:", and the viewer does not move. The wording is ours; the product owner may want to change it.

**A valid page scrolls there instantly, not smoothly.** A smooth scroll past twenty pages would draw all twenty on the way. The box empties after a jump, ready for the next number.

**The jumped-to page sits just below the sticky toolbar** (`scroll-mt-32`), so the toolbar never covers its top.

**Tests.** jsdom has no scrolling, so a test helper (`src/test/scroll.ts`) records which page the viewer asked the browser to scroll to. The Playwright smoke test now zooms to 200% and checks the page was redrawn at about twice the pixels.

**Fix after merge: the zoom test failed once in CI on main.** The fake `IntersectionObserver` only told observers about a scroll if they already existed. On a slow machine the test could scroll before the viewer had set up its observers, so the scroll was lost and the viewer stayed on page 1. Reproduced by making the viewer set up its observers one tick late, which failed with the same "Page 1 of 3" as CI. Fix, in test code only: an observer that starts watching after a scroll now reports the current position, as a real browser does, and both scroll tests wait for "Page 3 of 3" to show before going on. With the same delay forced, all 25 viewer tests pass. Alternative: re-running the CI job. Not taken, because it would only hide the timing bug.

**Known limits:** resizing the window still stretches drawn pages instead of redrawing them; the next zoom change redraws them sharp. Zoom resets to 100% each time a pattern is opened (remembering it is not asked for).

## Backlog item 3, Step 1: make and manage clips

Covers AT-3.1 to 3.4 and 3.7 to 3.10. The whiteboard (AT-3.5, 3.6) is Step 2 and waits on follow-up 13.

**A clip stores its box, not a picture.** Each clip is a page number plus a rectangle; the thumbnail is drawn from the PDF each time it is shown. Alternative: save a PNG snapshot when the clip is made. Not taken: the constitution says derived values are computed, a snapshot would need image storage, and a drawn clip stays sharp at any size. If the product owner wants clips to survive the PDF being replaced, that is a stored snapshot and must be asked for by name.

**The box is stored in fractions of the page (0 to 1, from the top-left corner), not PDF points or screen pixels.** Fractions do not change with zoom, screen size, or the PDF's own page units. The backend refuses a box that runs past the right or bottom edge (422), allowing for rounding.

**A clip stays on one page.** A box cannot cross from one page to the next. Asking the product owner if she ever needs a clip that spans two pages is a reasonable follow-up, but nothing in the acceptance tests asks for it.

**The backend does not check the page number against the PDF's page count.** That would need a PDF parser on the backend, which the stack does not have. The viewer only offers real pages; a clip for a missing page shows "This clip couldn’t be shown."

**Untitled clips are allowed** (AT-3.3). A blank title is saved as no title and shows as "Untitled clip". Titles are at most 200 characters, matching pattern titles; that limit is our guess.

**Delete is soft, through `DELETE /api/v1/patterns/{id}/clips/{clip_id}`.** The row stays with `is_deleted` set, and the API answers 204 and then 404 for it. Alternative: a named transition, `POST .../clips/{clip_id}/delete`. Not taken: from her point of view the clip is gone, there is no restore yet, and `DELETE` is what the constitution names for deletes (204). If a restore is ever wanted, it becomes `POST .../restore`. Renaming is `PATCH`, since it changes a field, not a state.

**Another user's clips answer 404**, the same as a clip that does not exist, as patterns already do.

**The Clips view shows up to 100 clips** (the API's largest page) and says "Showing the first 100 of N clips" past that. Paging the Clips view is not worth building before the whiteboard replaces this grid.

**The PDF and Clips views take turns** (AT-3.9), with a PDF / Clips switch above the viewer. The reading position is not kept when she switches back to the PDF; resume is backlog item 6.

**The clip tool is a button, "Clip an area".** It was first called "Clip", which sat right next to the "Clips" view button and was easy to mix up. While it is on, dragging over a page draws a box instead of selecting text, and a small form below the box asks for an optional title. The tool stays on after a save so she can clip several pieces in a row.

**Keyboard alternative** (accessibility floor): with the tool on, Tab to a page and press Enter to place a box, move it with the arrow keys, resize it with Shift and the arrow keys, press Enter again to go to the title, and Escape to throw the box away.

**Known limit on the iPad:** while the clip tool is on, a finger drag on a page draws a box instead of scrolling. Turning the tool off scrolls again. Touch clipping was not asked for beyond the laptop (AT-3.1 says "on a laptop or desktop").

**Tests.** jsdom has no layout or pointer capture, so `src/test/pointer.ts` gives a page a size on screen and stubs pointer capture. The Playwright smoke test drags out a clip on the real PDF and checks its thumbnail is drawn.

## Backlog item 3, Step 2: the clips whiteboard

Covers AT-3.5 and AT-3.6. The team chose (2026-10-12) to build one whiteboard per pattern now, matching AT-3.10, while follow-up 13 waits on the product owner.

**Whiteboards are their own table, and so are clip positions.** `whiteboards` holds a board for a pattern; `whiteboard_items` holds where a clip sits on a board. Alternative: `board_x` and `board_y` columns on `clips`. Not taken: if she wants several boards per pattern, or boards that mix patterns, a clip needs a spot per board. With separate tables that is an addition (more rows), not a reshaping of `clips`.

**Every pattern gets one board, called "Clips", when it is uploaded.** Migration `0004` gives patterns uploaded earlier theirs. Alternative: make the board the first time the Clips view is opened. Not taken: a `GET` that writes rows is surprising and harder to test.

**Only clips she has moved are saved on the board.** A clip she has never moved has no row; the board packs these into rows 760 pixels wide (an iPad held upright), in the order clips were made, sliding each one past any moved clip it would overlap. So a new clip never lands on top of one she arranged. Alternative: save a spot for every clip when it is made. Not taken: the backend would need to know each clip's drawn size and the row width, which belong to the screen. One side effect: dropping a clip on top of one she has never moved makes that one jump to the next open spot.

**The clip moved last is drawn on top.** The order comes from `moved_at`, which is a fact about the move; no separate stacking number is stored (constitution: derived values are computed).

**Moving is `PUT .../whiteboards/{id}/items/{clip_id}` with `{x, y}`.** It answers 201 with a `Location` the first time a clip is put on the board, and 200 after that. A move is not a state change, so it is not a named `POST` transition. Positions are whole board pixels from the top-left corner, at least 0 and at most 100,000.

**Only clips from the board's own pattern can go on it, never a deleted one (404 `clip_not_found`).** Deleting a clip takes it off the board.

**Dragging is built with pointer events, with no library.** The clip itself is the handle: dragging it moves it; on the iPad, dragging empty board space scrolls. A press that moves less than 4 pixels is a click, not a move. A drag or resize only follows the pointer while the button is held: if the browser never delivers the release (seen on a Mac on 2026-10-12, where hovering the corner afterwards kept resizing), the next movement with no button down, or a lost pointer capture, ends it. *Changed 2026-10-16:* it used to end without saving, so on Jacob's Mac a moved or resized clip jumped back to its old spot or size after she let go; it now keeps the spot or size it was last pulled to, as if the release had arrived there. A pointer cancel (the system taking over the gesture) still puts the clip back. After she lets go, the clip holds its new spot and size until the board's data catches up (or the save is refused), because the cache update lands a moment after the release and the old spot or size used to flash for a frame. The move shows at once and is put back, with a message, if the save fails.

**Keyboard alternative** (accessibility floor): each clip is a button. With it focused, the arrow keys move the clip 16 pixels, and 64 with Shift; each press is saved. Enter opens its options.

**Clips show at their real printed size, as the picture alone** (team decision from Jacob, 2026-10-12, after trying the first version: the 232-pixel cards with the name underneath were too small to read). A clip is drawn at 96 CSS pixels per printed inch, so a 2-inch chart is 2 inches on screen and clips keep their sizes relative to each other. A clip larger than 720 pixels on its longer side is scaled down to fit; one smaller than 96 is scaled up so it can be grabbed. The name shows as a hover tooltip and in the options panel, not under the picture. Alternative: fixed-size cards with the name printed below (the first version). Not taken: small print was unreadable, which is the point of a clip. The board grows as clips move out, and scrolls inside its box.

**She can resize clips** (team decision from Jacob, 2026-10-12; follow-up 20 had asked the product owner). A round handle on the clip's bottom-right corner resizes it by mouse or finger; it shows on hover, and always while the clip is open, since an iPad has no hover. With the keyboard, + and − on a focused clip make it 10% bigger or smaller. A clip keeps its shape: it follows whichever edge she pulls further, so the picture is never stretched. Its longer side stays between 96 and 1,600 pixels. "Reset size" in the options panel puts it back to printed size. Resizing a clip she has never moved saves it where it sits, and clips not yet moved are packed around it.

**Only the chosen width is stored, on the board item** (`whiteboard_items.width`, migration `0005`; null means printed size). The height follows from the clip's shape, so storing it would be a second copy that could disagree (constitution: derived values are computed). The width lives on the board item rather than on `clips` because it is about how the clip looks on that board; with more boards later, each can show it at its own size. Alternative: store a scale factor. Not taken: a width in board pixels stays meaningful if the printed-size rules change. `PUT` replaces the whole item, so a move sends the width again; leaving it out resets to printed size. The API refuses a width of 0 or less or over 1,600 with 422; the 96-pixel floor is the screen's rule, since a tall, thin clip can be narrower than 96 and still be grabbable.

**Rename and Delete live in an options panel opened by clicking a clip.** Clicking (or Enter) selects the clip: a thick outline in the accent color plus a panel above it (below it near the top of the board) with the name, page, Rename, Delete and Close. Only one clip is open at a time. Close, Escape, clicking the clip again, or pressing empty board space closes it. A drag never opens it. Alternative: buttons always visible on every clip. Not taken: they cover the picture and crowd the board.

## Patch: delete a pattern, with Recently Deleted

Not in the backlog's acceptance tests. Asked for by Jacob (2026-10-13): deleting a pattern puts it in a Recently Deleted folder for 30 days, where it can be restored; after 30 days it is deleted forever. He also chose that a deleted pattern's title can be used again, and that Recently Deleted has a "Delete forever now" button. These are team decisions awaiting the product owner (follow-up 21).

**A deleted pattern keeps its row, with `deleted_at` set** (migration `0006`). Its clips and whiteboard are untouched and come back with it. Alternative: an `is_deleted` flag, like clips. Not taken: the 30 days are counted from the moment of deletion, so the time is needed anyway, and a flag would be a second copy of "is it deleted" that could disagree with it. Whether it is in her library, in Recently Deleted, or expired, and when it will be removed (`purge_at` in the API), are all worked out from `deleted_at` and the current time, never stored (constitution: derived values are computed).

**A pattern leaves Recently Deleted the moment its 30 days are up, and a daily clean-up then removes it for good.** Every read compares `deleted_at` with now, so an expired pattern cannot be seen or restored even if the clean-up has not run yet. The clean-up removes the row (its clips, whiteboard and board items go with it by `ON DELETE CASCADE`) and then the PDF file. It runs when the backend starts and every 24 hours after that, as a task inside the backend's own lifespan. Alternatives: a separate scheduled job (cron or a container), or removing expired patterns lazily when she next opens Recently Deleted. Not taken: a separate job adds a moving part to Docker Compose and the deploy, and the lazy approach would never remove the patterns of someone who stops visiting, keeping files the requirement says must be gone. The constitution's "no job to keep a derived value fresh" rule is not broken: the job deletes data, it does not keep a stored value up to date. One limit: with several backend processes, each runs its own clean-up. That is harmless (the second finds nothing) but wasteful; revisit if hosting ever runs more than one.

**The row goes before the file.** If the commit fails, the file is still there to match the row. If deleting the file fails after the commit, a file nobody can reach is left behind; the clean-up logs the error and carries on rather than stopping for good.

**A deleted pattern's title can be used again** (Jacob, 2026-10-13). The "no two patterns with the same title" rule now covers only patterns in her library. The `(owner_id, title)` unique constraint became a unique index over rows where `deleted_at IS NULL`, which both SQLite and PostgreSQL support. If she restores a pattern whose title has been taken in the meantime, the API refuses with 409 `duplicate_title`, and the page asks for a new title and restores it under that name. Alternative: keep titles taken until the 30 days are up. Not taken by Jacob.

**Restore can take a new title, because patterns cannot be renamed yet.** `POST .../restore` accepts an optional `{"title": ...}`. Without it, there would be no way out of a title clash except deleting the newer pattern.

**Endpoints.** `DELETE /api/v1/patterns/{id}` moves a pattern to Recently Deleted (204), matching how clips are deleted. `GET /api/v1/patterns?deleted=true` lists Recently Deleted with the usual envelope, `q`, `sort` (now also `deleted_at` and `-deleted_at`) and paging. `POST .../restore` (200) and `POST .../delete-forever` (204) are named transitions. Restore and delete forever only work on a pattern in Recently Deleted: one still in her library gets 409 `pattern_not_deleted`, so a pattern can never be deleted forever in one step by mistake. Someone else's pattern, and an expired one, are 404 like any missing pattern. Every other pattern endpoint (the file, clips, whiteboards) treats a deleted pattern as not found.

**Migration `0006` rebuilds the patterns table, with SQLite's foreign keys off.** SQLite cannot drop a table constraint, so batch mode copies the table and drops the old one. With foreign keys on, SQLite treats that drop as deleting every pattern and cascades into clips and whiteboards, which would empty them. `alembic/env.py` now turns foreign keys off for the migration run and checks them (`PRAGMA foreign_key_check`) before turning them back on. A test fills a 0005 database with a clip and a whiteboard and checks they survive. The table is described in the migration (`copy_from`) instead of reflected, to avoid the users-table reflection warning seen in 0005.

**Deleting asks first, in place.** Delete (in the library) and Delete forever (in Recently Deleted) open a short question under the pattern, with focus on Cancel so a stray Enter never confirms; Escape cancels. Alternative: the browser's `confirm()` box. Not taken: it cannot be styled or tested with Testing Library, and on the iPad it looks unlike the rest of the app. After a delete or restore, the row disappears and focus moves to the message saying what happened.

## Backlog item 6: pick up where I left off

**Reading position is stored as one nullable page number on the pattern.** Each pattern will have a `last_viewed_page` value. `NULL` means the pattern has never had a reading position saved; in that case the viewer opens on page 1. The acceptance tests require resuming at a page, not at an exact vertical position within that page.

Alternative: a separate reading-position table. Not taken because each pattern belongs to exactly one user and the requirement needs only one current saved position per pattern, not a history of positions.

**The saved position is shared across devices, with the most recent save winning.** The product owner confirmed that the same pattern may be open on the laptop and iPad at the same time.

**Scrolling by itself does not save her place** (team, Jacob, 2026-10-15; replaces "every page change is saved"). Every in-app way out of an open pattern asks "Save your place?" first, with Save & leave, Leave and Keep reading: the back link, each link in the app header (Tailors Tac, My patterns, Add pattern), Sign out, and the browser's own Back and Forward. Jumping to a page and switching to Clips and back also do not save. The prompt uses React Router's `useBlocker`, so a link added to the header later is asked about too. Alternative: keep saving on every page change and also ask on leaving. Not taken: Jacob reported the silent saves as a bug, since they overwrite the saved page while she only browses ahead.

**Browser close/reload/background is the exception because no custom prompt can be shown there.** When the document is hidden or receives `pagehide`, the frontend sends the current page with a keepalive request so Safari can finish it while the tab reloads, closes, or the iPad app is backgrounded. This preserves the user's choice during ordinary in-app browsing while covering AT-6.1 and AT-6.3, whose normal iPad workflow may end by closing or backgrounding Safari.

**The current page uses a narrow band around the viewport midpoint, not a zero-height line.** A zero-area `IntersectionObserver` root is unreliable in Safari; a 2% band keeps the same "page at the middle of the screen" behavior while allowing iPad Safari to report intersections consistently.

Alternative: keep a separate position per device or session. Not taken because AT-6.2 requires the reading position to carry across devices.

## Backlog item 5, Step 1: notes backend

Covers the backend for AT-5.1 to 5.5 and 5.8 (typed notes in a sidebar). Drawing on the PDF (AT-5.6, 5.7) is a separate feature and is not built. The team confirmed the choices below on 2026-10-13 before any code was written.

**A note is tied to a page, with no position on it.** Each note has a `page_number` and its text, and nothing else that places it. Alternative: an optional spot on the page in fractions (x, y), like a clip's box, so notes could later be shown over the PDF. Not taken (team, 2026-10-13): the product owner put typed notes in a sidebar, and AT-5.2 says she reads them "without placing a typed-note marker over the PDF content". A position nothing shows would be a guess at a future feature; if one is ever wanted, it is one added column.

**No link from a note to a clip yet.** Whether a note can be attached to a clip is still open (follow-up 9), and "attaching a note to a clip" is one of the older acceptance tests the team has not restored or cut (team decision 3). Alternative: a nullable `clip_id` now, ready for later. Not taken (team, 2026-10-13): a column nothing reads or writes cannot be tested, and adding it later is a small migration.

**A note is text only, no title.** The acceptance tests speak only of a note's text ("edit its text"). Alternative: a title plus a body. Not taken: nothing asks for a title, and the sidebar already says which page a note is for. Text is trimmed; a note with nothing left after trimming is refused (422), since an empty note in the sidebar says nothing.

**Note text is at most 2,000 characters.** Room for a few paragraphs about one step. This limit is our guess (follow-up 22). Line breaks inside the text are kept.

**Editing changes the text only; a note stays on its page.** `PATCH .../notes/{id}` takes `{"body": ...}`. Alternative: allow `page_number` too, to move a note. Not taken: no requirement asks for moving notes (follow-up 23). A `page_number` sent to `PATCH` is ignored, as extra fields are when renaming a clip.

**Delete is soft, through `DELETE /api/v1/patterns/{id}/notes/{note_id}`** (204, then 404), with an `is_deleted` flag. This matches clips: there is no restore for a single note, so the moment of deletion is not needed. If a restore is wanted later, it becomes `POST .../restore`.

**Notes go with their pattern.** A pattern in Recently Deleted answers 404 for its notes, its notes come back when it is restored, and when it is deleted forever its notes are removed with it (`ON DELETE CASCADE`). Another user's notes answer 404, the same as notes that do not exist.

**The list has a `page_number` filter** on top of the standard `q` (searches the text), `sort` (`created_at`, `page_number`, each either way) and paging. The sidebar reads one page's notes at a time. Within a page, notes stay oldest first in both page orders, so they read in the order she wrote them. One index covers `(pattern_id, page_number)`.

**No business rule refuses a note, so no endpoint answers 409.** Empty text and a bad page number are schema errors (422); someone else's pattern or note is 404. Alternative: invent a rule (such as a cap on notes per page) so the frontend has a 409 to handle. Not taken (team, 2026-10-13): the constitution's "at least one 409" MSW handler is for the app as a whole, and the pattern endpoints already have real ones.

**The notes migration is `0008`, after Story 6's `0007`.** Notes and Story 6 were built at the same time from the same base, and both first used `0007`. Story 6 reached `main` first, so the notes migration was renumbered to follow it when the branches were merged (2026-10-14). Alternative: an Alembic merge revision joining two `0007` heads. Not taken: neither migration depends on the other, and one straight chain is easier to read and to downgrade.

**The backend does not check `page_number` against the PDF's page count,** for the same reason as clips: there is no PDF parser on the backend. The viewer only offers real pages.

## Backlog item 5, Step 2: the notes sidebar

**The sidebar shows only the notes for the page she is reading** (team, 2026-10-13, on the product owner's "each note is tied to a page"). The page is the viewer's current page: the one crossing the middle of the screen, or the one she jumped to. Alternative: every note in the pattern, grouped by page. Not taken: AT-5.2 asks for the current page's notes, and a long list for the whole pattern would push the page's own notes out of sight.

**A Notes button in the viewer's toolbar opens and closes the sidebar; it starts closed.** The reading column is at most 896 pixels wide (`max-w-4xl`), so a sidebar always beside the pages would make every page about a third smaller. Alternatives: always open; or widen the app's column. Not taken: always open costs reading size on every visit, and widening the column changes every page of the app, which this item does not cover. Whether she wants it open by default is follow-up 24. Notes is in the PDF view only; the Clips view has none.

**On wide screens (1,024 pixels and up) the sidebar sits beside the pages and stays in view as she scrolls; on narrower ones it is a sheet along the bottom of the screen, up to 45% of its height.** An iPad held upright is narrower than 1,024 pixels. A sidebar stacked above the pages would scroll away the moment she starts reading. While the sheet is open, the pages get extra space at the bottom so the last page can scroll up past it. The sticky sidebar starts 9rem from the top to clear the toolbar, which wraps to two or three rows; this is a fixed guess, not measured, and is checked by eye only (jsdom has no layout).

**While she writes, edits or deletes a note, the sidebar stays on that note's page.** If she scrolls on, a line says which page she is reading now, and the sidebar catches up when she saves or cancels. Alternative: follow the current page all the time. Not taken: the list, and the page a new note is saved to, would change under her while she types.

**The sidebar reads one page's notes at a time** (`GET .../notes?page_number=N`, up to 100), each page cached separately by TanStack Query. Scrolling past many pages asks for each one's notes; they are small and cached, so this is cheap. Past 100 notes on one page it says "Showing the first 100 of N". Any change to a note refreshes every page's notes for that pattern.

**Edit and Delete are on every note, described by the note's own text** (`aria-describedby`), so a screen reader knows which note each button is for. Edit opens the same labelled box used to add a note; Delete asks first with the existing in-place confirm, focus on Cancel. Escape cancels both. After saving, editing or deleting, focus moves to a short message ("Note saved.", "Note updated.", "Note deleted."); after a cancel it goes back to the button she started from.

**The Notes button sits before "Clip an area" in the toolbar.** Placed after it, it broke the clip tool's keyboard path: with the tool on, the next Tab must reach page 1 (two existing tests caught this).

**There is no 409 handler for notes,** because no note endpoint can answer 409 (see Step 1). The MSW handlers return the real API's 404s and 422s for notes.

**Not run in this session:** the Playwright smoke test (Docker was not running on this machine). It now adds a note and finds it after a reload; run `docker compose up --build --wait` and `pnpm e2e` before merging. `pnpm format:check` also fails locally on files this change did not touch, because this checkout has `core.autocrlf=true` and Prettier wants LF; CI checks out LF.

## Backlog item 5, Step 3: markup backend (drawing on the PDF)

Covers the backend for AT-5.6, 5.7 and the drawing half of 5.8. The drawing tool in the viewer is the next step. The plan was agreed with the team on 2026-10-15 before any code was written.

**Team answers from Jacob, 2026-10-15** (the product owner had left these open in follow-up 10):

| Question | Answer |
|---|---|
| Finger or Apple Pencil on the iPad? | Both draw while draw mode is on. A scroll bar along the side scrolls the pages (later replaced by page arrows; see Step 4). |
| Erasing | An eraser tool, plus an Undo button. |
| Colours | Chosen from a colour wheel. |
| Printing drawings | A later follow-up; not built now. (Built 2026-11-12; see "2026-11-12 — Print with drawings".) |

**A drawing is a layer over the page; the uploaded PDF is never changed.** Each pen line (a "stroke") is saved as its own row: the page number, its points, its colour and its thickness. Alternative: write the marks into the PDF file. Not taken: it needs a PDF-editing library that is not in the locked stack, it risks damaging her original, and erasing or undoing one line would mean rewriting the whole file.

**Points are fractions of the page (0 to 1, from the top-left corner),** like a clip's box. A line drawn at 100% zoom on a laptop lands in the same place at 250% on an iPad (AT-5.7). Thickness is a fraction of the page's width for the same reason, so a line gets thicker as she zooms in, as ink on paper would.

**The points are one JSON column, not a row per point.** A line is always read and written whole, and SQLAlchemy's `JSON` type works on both SQLite and PostgreSQL. Alternative: a `stroke_points` table. Not taken: thousands of rows per page for no query that needs them.

**Limits are our guesses** (follow-up 25): up to 10,000 points per line (about 40 seconds of slow Apple Pencil drawing), thickness from 0.05% to 5% of the page's width, and a colour as `#rrggbb`, stored lowercase. A single point is allowed: a tap makes a dot. Points outside the page are refused (422); the browser keeps them inside.

**Erase is a soft delete (`DELETE .../strokes/{id}`, 204), and undoing an erase is `POST .../strokes/{id}/restore`** (200). Undoing a line just drawn is the same `DELETE`. Restoring a line that was never erased is refused with 409 `stroke_not_erased`, a state-transition rule like `pattern_not_deleted`. Alternative: hard delete, with undo re-creating the line as a new row. Not taken: the constitution prefers soft deletes, and a re-created line would get a new id and a new place in drawing order.

**No edit endpoint.** A line is never changed after it is drawn: she erases it and draws again. Moving or recolouring lines was not asked for.

**The list has no `q`.** The constitution asks every list for free-text search over named fields, but a line has no text to search. The `page_number` filter, `sort` (`created_at` either way) and paging are there. Oldest first is drawing order, so a later line is painted over an earlier one.

**A page with more than 100 lines is read in several requests.** The constitution caps `page_size` at 100, and a well-marked page can pass that. The viewer will ask for page 2, 3 and so on until it has `total`. Alternative: a larger cap for this one endpoint. Not taken: it would break the convention every list shares.

**Lines go with their pattern,** as notes do: they are hidden (404) while the pattern is in Recently Deleted, back when it is restored, and removed when it is deleted forever (`ON DELETE CASCADE`). Another user's lines answer 404 (AT-5.8).

**Migration `0009` creates the `strokes` table** with an index on `(pattern_id, page_number)`, because the viewer reads one page at a time.

## Backlog item 5, Step 4: the drawing tool

Covers the viewer side of AT-5.6 and 5.7, built on Step 3's backend and the team's answers from 2026-10-15 (see Step 3).

**A Draw button in the viewer's toolbar turns draw mode on and off.** It sits between Notes and "Clip an area" (which stays last, for the clip tool's keyboard path). While it is on, a second row shows Pen and Eraser (one pressed at a time, shown by underline as well as colour), a Colour picker and Undo. Draw mode and the clip tool are one at a time: both take over a drag on the page, so turning one on turns the other off.

**Draw mode is off each time a pattern opens.** Notes and the clip tool are remembered per pattern (Story 6), but draw mode stops a finger from scrolling, so reopening a pattern in it would feel broken. Alternative: remember it like the clip tool. Not taken for that reason.

**A finger, an Apple Pencil and a mouse all draw** (team answer). Pointer Events give one code path for all three. While a line is being drawn, any other pointer (a second finger, a resting palm) is ignored. The browser's smoothed-out in-between positions (`getCoalescedEvents`) are used when it has them, so fast Pencil lines stay smooth. Points closer than one screen pixel to the last are dropped, and a line stops growing at the server's 10,000-point limit.

**In draw mode, Previous and Next arrows beside the page number move through the pattern** (team decision, 2026-10-15). A finger on a page draws, so it cannot scroll. The team first asked for "a scroll bar on the side", and four versions were built and tried on a phone: a thumb mapped to the whole pattern, a swipe strip, a thumb that stayed under the finger with a page label, and that thumb with Safari's own touch scrolling cancelled. Every one still "jumped all over the place" on a real phone, while behaving in Chromium at phone size; the cause was never confirmed (best guesses: the toolbar covering the bar, and Safari's own scrolling fighting the bar's). The team then chose arrows: "a page picker where you can arrow left and right on each page". Next brings the next page's top to just below the toolbar. A page taller than the room below the toolbar is shown a screenful at a time first (less 48 pixels of overlap, so she keeps her place), and Previous goes back to a page's top before the page before it. They are buttons, so they work by keyboard too. Alternatives: the scroll bar versions above, or a page slider. Not taken: the team chose arrows after trying the bar.

**Known limit: sideways scrolling in draw mode.** Above 100% zoom the pages scroll sideways inside their box, and in draw mode a finger on a page draws instead. Zoom back to "Fit width" (or turn Draw off) to move sideways. A second, horizontal bar can be added if it gets in the way.

**The colour picker is the browser's own (`<input type="color">`).** On the iPad and the Mac it opens the system colour picker, which has a colour wheel. No new dependency. The pen starts a deep pink (`#d81b60`) that shows up on black-and-white pattern pages. Picking a colour switches back to the pen.

**One pen thickness, 0.4% of the page's width** (about 3 pixels on a page filling an iPad held upright). Thickness choices were not asked for; the backend already stores a thickness per line if they are wanted later.

**The eraser removes a whole line it touches** (a "stroke eraser", like Apple Notes' object eraser). It reaches 12 screen pixels around the pointer plus half the line's thickness, and fills in the path between pointer reports so a fast sweep still catches lines it crossed. Alternative: a pixel eraser that cuts lines in two. Not taken: it would mean editing saved lines, which the backend deliberately does not do (Step 3), and the team asked only for "an eraser tool".

**Undo takes back her last action while the pattern is open:** a line she drew is erased; one sweep of the eraser is brought back whole, however many lines it took. The history is not saved: closing the pattern clears it. Undo is greyed out while nothing can be undone or while an undo is being saved. There is no Redo (not asked for).

**Lines appear at once and are saved when the pen lifts.** A line that fails to save disappears with "That line wasn't saved." and the server's reason; an erase that fails puts the line back with "That line wasn't erased." A page whose drawings fail to load says so on the page, with Try again. Only the pages near the screen ask for their lines, as with drawing the pages themselves.

**Lines are SVG over each page's canvas,** in the page's own PDF units, so they stay sharp and in place at every zoom level without redrawing. Screen readers hear "Drawings on page N: 3 lines" for a page that has any.

**Drawing is pointer-only.** The accessibility floor asks for every control to work by keyboard. Every button, the colour picker and the page arrows do; freehand drawing itself has no sensible keyboard form. Alternative: arrow keys moving a pen. Not taken: nobody would draw on a pattern that way.

**On a phone, the top bars take less room** (team request, 2026-10-15: "the task bar at the top takes up too much of the screen on any mobile version"). Below tablet width (640 pixels): the app header scrolls away with the page instead of sticking; Go to page and zoom fold behind a More button; the viewer's buttons are narrower; and the draw and clip hints are kept for screen readers only. The hints are screen-reader-only below laptop width (1024 pixels), so an iPad held upright also gets the room. In draw mode on an iPhone-sized screen this takes the toolbar from about 230 pixels to about 175, and the header (about 155 pixels) no longer stays on screen. Alternatives: a menu button for the header links, or hiding the toolbar while drawing. Not taken: bigger changes than the ask needed; either can follow if the phone still feels cramped.

**Clips do not show drawings.** A clip is drawn from the PDF itself (backlog item 3), so a line drawn over a clipped area is not in the clip's picture. Whether it should be is follow-up 26.

**Not changed: one existing test is flaky on `main`.** "remembers Notes and Clip mode after signing out and back in" (`PatternPage.test.tsx`) failed 6 of 8 runs on its own on unchanged `main` code, and occasionally in the full suite. After signing in, the app sometimes returns to the pattern instead of the library, so the "Pattern 1" link it waits for is not there. The sibling test in `PatternClips.test.tsx` already accepts either. Left alone because it is outside this item; worth the same fix.

## Visual refresh, Step 1: brand colours, fonts and name

Outside the backlog: a team request (Jacob, 2026-10-15) to give the app a consistent look built from the new Tailors Tac logo. No feature or behaviour changes. Logged here so the product owner sees it (follow-up 28). The design proposal, with three directions and mockups, is kept in the project's shared design folder.

**Direction B, "Stitch & Grid", was chosen** (Jacob, 2026-10-15). Alternatives: A, "Soft Studio" (rounded, sky-blue pill buttons, one rounded font) and C, "Navy Atelier" (navy header, dark workspace around the PDF). Not taken: A looked generic, and C's dark areas are heavy for long reading on the iPad. B uses the logo's dashed stitch line as its signature detail and turns the whiteboard into a cutting mat with a 1-inch grid; those come in later steps.

**The app is called Tailors Tac** (Jacob, 2026-10-15). The header, browser tab, loading message, "couldn't reach" messages and nginx's "restarting" message say Tailors Tac instead of Pattern Clipper. The repository, package names, README title and the API's OpenAPI title are not renamed here; that is a separate, wider change.

**Brand colours are the logo's exact colours** (Jacob, 2026-10-15: "match the color palette from the logo"): navy `#07466A`, sky `#4AB7EA`, coral `#FD5B6A` and wash `#EAF8FE`, sampled from the logo file. Sky and coral are too light to read as text on white (2.3:1 and 3.0:1; the floor is 4.5:1), so they are used only as fills and lines, and text on them is ink (`#0B2E45`, a darker step of the logo navy; 6.2:1 on sky, 4.6:1 on coral). Alternative: darker shades of sky and coral for text. Not taken: Jacob asked for the logo's colours, and keeping them off text gives the same readability. The header wordmark shows "TAC" in sky like the logo; a logotype has no contrast requirement under WCAG, and the link's name still reads "Tailors Tac".

**Existing token names keep their meaning, with new values,** so every screen changes at once and no component needs editing: `ink` (body text), `paper` (page background), `thread` (links, focus and primary buttons, now navy instead of brick red), `muted`, `danger`. New tokens fill the gaps: `navy`, `sky`, `coral`, `wash`, `surface`, `line`, `success`, `warning`, and `font-display`. `danger` stays a red (`#B91C3C`) separate from coral so Delete never looks like a selected item. Later steps move hard-coded `bg-white` and `border-ink/20` onto `surface` and `line`.

**Fonts: Lexend for headings, Figtree for everything else, stored in the repo** as latin-subset `woff2` files with their SIL Open Font License texts. Alternatives: the `@fontsource` packages, or loading from Google Fonts. Not taken: the first adds dependencies the stack contract says to ask about; the second makes every visit call Google and fails offline on a local network.

**Favicon and iPad home-screen icon** are the round logo mark as PNGs, replacing the ✂ SVG.

## Visual refresh, Step 2: shared components

Same team request as Step 1; no feature or behaviour changes. Restyles the shared Button, TextField, FileField, notes textarea, Alert and ConfirmPanel, so every screen that uses them changes together.

**Field borders use a new `field` colour (`#6F8CA2`, 3.5:1 on white)** instead of `ink/20` (about 1.85:1). WCAG asks for 3:1 for the edge of a control a user has to find. Alternative: the softer `line` colour. Not taken: it is below 3:1. Focus adds a sky ring around the existing navy outline; an error makes the border 2px red, so the error is not shown by colour alone (the message text and `aria-describedby` are unchanged).

**One `fieldClasses()` helper in `TextField.tsx`** gives text inputs, the notes textarea and the file picker the same look. Alternative: copy the class string into each. Not taken: three copies drift apart.

**New tokens `radius-control` (10px), `radius-card` (12px) and `shadow-card`,** so later steps round and lift cards the same way. Buttons are 44px tall (Apple's minimum touch size) with a slightly darker bottom edge, like a pressed seam. Primary is navy, Secondary is white with a field border, Danger stays red.

## Open follow-ups for the product owner

1. **Usernames:** are 3–30 characters of letters, numbers, `_`, `.`, and `-` acceptable?
2. **Sign-up signs her straight in:** fine?
3. **400-day cookie:** should using the app renew it, so she is only signed out after 400 days *without* using that device?
4. **Titles:** is a 200-character maximum fine? Should "Chloe " (trailing space) count as the same title as "Chloe"? We assumed yes.
5. **Viewing a PDF:** is opening or downloading the PDF part of Story 1, or a later story?
6. **Upload progress:** is "Uploading…" enough, or does she want a percentage for large files?
7. *(Answered 2026-10-09: a separate display name.)* **Name at sign-up:** she asked for "name and email". Does "name" mean the existing username, or a separate display name (such as "Jane Smith") to add alongside it?
8. **Notes on the laptop:** can a laptop-only user create, edit and delete notes, or only read them? We assumed full use on both.
9. *(Partly answered 2026-10-09: tied to a page; the team confirmed on 2026-10-13 that the sidebar shows only the current page's notes. Attaching to a clip is still open.)* **Sidebar notes:** is each note tied to a page or step (so the sidebar shows the current page's notes), or does the sidebar list every note for the pattern? Can a note still be attached to a clip (AT-5.3)?
10. *(Partly answered 2026-10-09: on both devices, and drawings print. Erase, colours and undo answered by the team on 2026-10-15: an eraser tool, an Undo button, and a colour wheel. Confirm with her. Printing drawings was built on 2026-11-12, as a choice each time she prints; see follow-up 44.)* **Drawing:** is drawing iPad only, or on the laptop too? Can she erase, choose colours, or undo? Should drawings show when she prints the PDF?
11. **Clipper shape:** rectangle only, or does she also want freeform (lasso) snips?
12. *(Answered 2026-10-09: free arrangement on a whiteboard, no groups or folders.)* **Organizing clips:** what does "organize" mean beyond placing them on the whiteboard: groups, folders, tags (backlog item 4), or colour?
13. *(Answered 2026-10-09: as many whiteboards as she needs. Still to settle: can one whiteboard hold clips from several patterns, can one clip sit on several boards, and which board does a new clip go on? One board per pattern is built for now.)* **Whiteboard scope:** is there one whiteboard per pattern, or one for her whole library?
14. **Printing:** the whole PDF, chosen pages, or clips? Is the browser's own print enough?
15. *(Answered 2026-10-09: yes, a pattern can be open on both at once. AT-6.2 and the resume design must handle that.)* **Using both devices at once:** with the laptop printing and the iPad reading, will she have the same pattern open on both at the same time? This affects reading-position resume (AT-6.2 assumes one device at a time).
16. **Pinch-to-zoom on the iPad:** Safari's own pinch works but makes text soft. Does she want a pinch that redraws pages sharp, or are the zoom buttons enough?
17. **Maximum zoom:** is 300% of the reading column's width enough for the smallest print in her patterns?
18. **Clips across pages:** does she ever need one clip that spans two pages, such as a pattern piece split across a page break?
19. **Many clips:** the whiteboard shows the first 100 clips of a pattern. Is that enough?
20. **Resizing clips:** does she want to make clips bigger or smaller on the whiteboard, or only move them? *Built on 2026-10-12 as a team call (see Step 2); confirm she wants it.*
21. **Deleting patterns:** is a Recently Deleted folder that keeps patterns for 30 days what she wants? Should a deleted pattern's title be free to use again, and should she be able to delete forever without waiting? *Built on 2026-10-13 as a team call (see the Recently Deleted patch); confirm all three.*
22. **Note length:** is 2,000 characters enough for one note?
23. **Moving a note:** does she ever need to move a note to a different page, or is deleting and writing it again enough?
24. **Notes sidebar open by default?** It starts closed, behind a Notes button, so pages keep their full width. Does she want it open whenever she opens a pattern?
25. **Drawing limits:** is one line of up to 10,000 points (about 40 seconds of slow drawing) enough, and is a thickness from 0.05% to 5% of the page's width the right range?
26. **Drawings in clips:** should a line drawn over part of a page show in a clip of that part?
27. *(Resolved 2026-10-19 from AT-6.1 and AT-6.3: browser close/reload/background keeps the current page automatically; ordinary in-app navigation still asks.)* **Saving her place:** her place is not silently updated just because she scrolls, but a browser lifecycle exit must preserve the current page because Safari cannot show the app's custom save prompt then.
28. **New look and name:** the app is now called Tailors Tac and uses the new logo's colours (team, 2026-10-15; see Visual refresh). Is she happy with the name and the look?
29. **Project fields:** is a name required, with size and fabric optional? Is free text right for size ("12", "M", "12 graded to 14 at the hip"), or does she want a fixed list? Are 200, 100 and 1,000 characters enough for name, size and fabric?
30. **Changing a project:** does she need to edit or delete a project, or mark one finished? Only create and read are built (AT-7.1 to AT-7.8 ask for no more).
31. **Moving a note between scopes:** should a note be movable from the pattern to a project, or between projects? Not built; she deletes it and writes it again.
32. **Project notes elsewhere:** should a project also list all of its notes across pages in one place, rather than only page by page in the sidebar?
33. **Largest PDF when hosted:** the hosted app keeps PDFs in Supabase, whose free plan refuses files over 50 MB, so a 50 to 100 MB pattern fails to upload there with "could not be saved right now" (locally the limit is still 100 MB). Are her patterns ever over 50 MB? If so, the options are a paid Supabase plan, another storage host, or a 50 MB limit for everyone.
34. **Clip sidebar on the whiteboard** (off-backlog, asked for by Jacob on 2026-10-28; see "2026-10-28 — Clip sidebar on the whiteboard"). New clips now wait in a sidebar and only go on the board when she drags them there or presses "Add to board". Before, every clip appeared on the board by itself. Is she happy with that change?
35. **Drawings in clips: snapshot or live** (bug fix asked for by Jacob on 2026-10-28; see "2026-10-28 — Drawings kept in clips"). A clip now keeps a copy of the drawn lines it covered when she made it, so erasing or drawing on the page later does not change the clip. Jacob chose this over a clip that always shows the page's current drawings. Is a frozen copy what she expects? Clips made before the fix show no drawings.
36. **Projects hold patterns** (team change asked for by Franklin on 2026-10-28; see "2026-10-28 — Patterns filed under projects"). A project is now something she is making from one or more patterns, and a pattern can be filed under several projects, each at its own size. Before, a project was one make of one pattern. AT-7.1 to AT-7.8 need rewording to match. Is this what she wants?
37. **Projects as folders** (Jira SCRUM-26, asked for by Jacob on 2026-10-28; see "2026-10-28 — Projects as folders"). This changes how Franklin's projects (PRs #27, #28, #35) look and work: projects are now Google Drive-style folders that can sit inside each other, patterns are dragged into them or assigned from a window, and deleting a folder sends the patterns that are only in it to Recently Deleted. Is this the flow she wants? Should a deleted folder's patterns really go to Recently Deleted, or stay in the library? *(Second question answered by the team 2026-11-11, Franklin: they stay in the library. See "Backlog item 11: PDFs stay when a project is deleted". Confirm with her.)*
38. **Several PDFs for one project** (product owner feedback relayed by Dr. Garrett, 2026-10-28: "she can't upload more than one PDF for a project even though she often needs to"; see "2026-10-29 — Editing a pattern's details and sizes"). A project can now hold many patterns, each its own PDF. If she means one pattern that comes as several files (for example instructions and pattern pieces) and should be treated as one item, that is not built. Jacob is asking Dr. Garrett which she means. *(Answered 2026-10-29 by the product owner, through Dr. Garrett: "instructions are usually separate from the pattern. Also there could be a printable pattern and a projector file that are separate." See "2026-10-29 — Several PDFs for one make".)* Is labelling each PDF and grouping them in a project folder enough, or does she want them shown as one item?
39. **Notes always beside the PDF** (team change asked for by Jacob on 2026-10-29; see "2026-10-29 — Notes on both sides of the PDF"). This changes how notes (item 5) and project notes (item 7) look: they are always on show, project notes to the left of the PDF and pattern notes to the right, read-only until she turns on Edit notes. Before, she opened a Notes sidebar and chose a project with "Show its notes". Is this what she wants on her iPad, where only one list shows at a time?
40. **Naming her own file types** (team change asked for by Jacob on 2026-10-29; see "2026-10-29 — Several PDFs for one make"). Choosing Other on a PDF lets her type a name such as "Fabric chart", which becomes its label and a choice for later uploads. Does the product owner want this, and are there types she would like offered from the start?
41. **PDFs stay when a project is deleted** (backlog item 11, asked for by Franklin on 2026-11-11; see "Backlog item 11: PDFs stay when a project is deleted"). Deleting a project no longer sends the PDFs only in it to Recently Deleted; they all stay in her library. Is that what she wants? PDFs that went to Recently Deleted with a project before this change are brought back by migration `0021` (Franklin's choice, 2026-11-11); confirm she is happy to find them in her library again.
42. **Photos become PDFs** (Sprint 3 feature 1, Jacob; see "2026-11-06 — Photos become PDFs"). Choosing several photos at once makes one PDF with a page per photo, in the order picked; only the PDF is kept. Each page is US Letter wide and as tall as the photo needs. Is one PDF the right result when she picks several photos, and is the page shape right for printing (feature 4)?
43. **Split at upload, and "File" as the umbrella word** (Jacob, 2026-11-11; see "2026-11-11 — Split at upload and simpler wording"). Splitting moved from the pattern page into the upload form, where each part gets a type and pages and is named "Title - Type". Is upload the only place she'd want to split, or does she also need to split a file already in her library? And is "File" the right word in place of "PDF"?
44. **Print with drawings** (Jacob, 2026-11-12; see "2026-11-12 — Print with drawings"). Print now asks "Would you like your drawings included?" every time, and with drawings it prints a copy of the file with her lines on the pages. Notes are never printed. Her 2026-10-09 answer was that drawings show when she prints; is a choice each time right, or should drawings always print? Should the question be skipped for a file with no drawings?
45. **Project checklist: what goes on it** (backlog item "Project Lifecycle Checklist", brought by Franklin on 2026-12-03; see "2026-12-03 — Project lifecycle checklist (built on the default design)"). Is the checklist the steps of making the garment (wash fabric, cut, sew, hem), a shopping list for the materials, or both?
46. **Project checklist: starting list.** Should a new project start with a ready-made list of common steps that she can change, or start empty? If ready-made, which steps? Our guess is in the section below.
47. **Project checklist: her own starting list.** If she changes the steps, should that become the starting list for her future projects, or change only this one project?
48. **Project checklist: changing steps.** Within one project, can she add, rename, reorder and remove steps?
49. **Project checklist: what it belongs to.** One checklist for the whole project, or one for each file in it (a bodice pattern and a skirt pattern each with their own)? Does a folder inside a project get its own checklist?
50. **Project checklist: steps that point into the PDF.** Should a step be able to point to a page of the instructions, so tapping it opens that page?
51. **Project checklist: seeing progress.** How does she want to see how far along a project is: "4 of 10 done", a bar, on each project's tile on the Projects page, or only inside the project?
52. **Project checklist: finished projects.** When every step is ticked, is the project finished? Does she want to mark a project as planned, in progress or finished herself, and should finished projects move out of the way (still findable)? This also answers part of follow-up 30.
53. **Project checklist: dates.** Should the app keep the date each step was ticked, or a date she plans to finish by?
54. **Project checklist: notes on a step.** Does she want a short note on a step ("used 1.5 cm seams"), or are page notes enough?
55. **Project checklist: offline.** Will she tick steps on the iPad with no internet? Downloaded files are read-only offline today, so ticking offline would be new work.
56. **Pattern folders** (Sprint 5 feature 1, Jacob, 2026-12-07; see "2026-12-07 — Pattern folders (Sprint 5 feature 1)"). A pattern's files (pattern, instructions, projector file) can now sit together in a named pattern folder such as "Fall Dress", in the Pattern Library and inside projects. Sizes are still kept per file in each project. Should a pattern folder in a project have one size for all its files instead? And is "pattern folder" the word she would use?
57. **Finished projects** (Sprint 5 feature 2, Jacob, 2026-12-08; see "2026-12-08 — Finished projects"). Built: one optional sale price per project, completion date asked for (today by default) when marking complete, optional photos, Mark in progress to undo. For the product owner: is one total price right, or does she sell several items from one make separately? Should finished-make photos go into Export project and offline downloads? Is 20 photos per project enough? Does ticking every checklist step mean anything for Mark complete (follow-up 52)?

## 2026-10-29 — Several PDFs for one make

The product owner answered follow-up 38 (2026-10-29, through Dr. Garrett): one make often needs several PDFs, such as the pattern, its instructions, a printable pattern and a projector file. Jacob asked for a general upload where she says what each PDF is, and chose to rename the library to match (2026-10-29).

**Each upload says what it is** (`patterns.kind`, migration `0017`): Pattern, Instructions, Projector file or Other, as a lowercase `StrEnum` (`pattern`, `instructions`, `projector_file`, `other`). The upload form asks "What is this?" and starts on Pattern; left out of the request, it is a pattern, and every PDF uploaded before now is one. Edit details can change it (`PATCH /patterns/{id}`). The kind shows as a label, in words, on the library, on folder tiles (`pattern_kind` on each filed pattern) and on the pattern page.

**Other can be given her own name, which becomes a type she can pick again** (Jacob, 2026-10-29: "When you click other, I think you should be able to create a new file type"). Choosing Other opens an optional "Name this type" box (`patterns.kind_name`, up to 50 characters, migration `0018`). The name is the PDF's label wherever the kind shows, and the types she has named appear as choices beside Pattern, Instructions and Projector file the next time, A to Z (`GET /patterns/kind-names`, the standard list envelope with `q`, `sort=name`, `page`, `page_size`). The list is derived from her PDFs, not stored on its own, exactly as her own Designer Tags are: a name counts once whatever its capitals, a PDF in Recently Deleted does not count, and a type drops off once no PDF uses it. The kind stays `other` underneath, so a name is kept only with Other: changing a PDF to another kind clears it, and a name sent without a kind is ignored. A blank name means plain "Other". Alternative: a separate table of types she can create, rename and delete. Not taken: that adds screens to manage the list, and a type with no PDFs left would hang around; deriving it is how Designer Tags already work. Follow-up 40 asks Dr. Garrett.

**PDFs for one make are grouped by putting them in the same project folder.** "Upload a PDF here" inside a folder opens the upload form with that folder ticked, and comes back to the folder. Alternative: one pattern that holds several PDF files, with a tab for each in the reader. Not taken: clips, notes, drawings, the reading position and offline copies all belong to one PDF today, so every one of them would need reworking, and folders already group PDFs. Each PDF keeps its own clips, notes and reading position.

**Wording follows what the library now holds.** "My patterns" is "My library", "View all patterns" is "View all files", "Add pattern" is "Add PDF", and a folder's "Add patterns" is "Add from library" with its list headed "Files". Inside the code, the API, the database table and most other wording ("Delete pattern", "Pattern not found") still say pattern. Alternative: rename them all. Not taken: it would touch every route, migration and test for no change she would notice; it can be done later if the product owner wants it.

## 2026-10-29 — Notes on both sides of the PDF

Outside the backlog: a team request (Jacob, 2026-10-29). Jacob found "Show its notes" on a project card confusing, and asked for project notes to be clearly labelled on the left, notes always on show on both sides, and the Notes button only for adding and editing, with smaller read-only notes when it is off. Follow-up 39 asks Dr. Garrett.

**Wide screens (1024px and up, including an iPad turned sideways) have three columns:** the project's notes on the left, headed with the project's name ("Fall 2026 notes"), the PDF in the middle, and the pattern's own notes on the right. Each shows the page she is reading. The project column has a sky top edge, but its heading says which project, so the colour is never the only clue. Alternative: both lists stacked in one sidebar, as before. Not taken: Jacob asked for separate sides. To leave the PDF room between two columns, the reader reaches past the page's usual 56rem width, up to 80rem, and each column is 14rem.

**Which project is on the left:** the one in the link (`?project=`), which opening a pattern from a project folder now sets; otherwise the first project the pattern is in. A "Project" dropdown switches when it is in more than one. A pattern in no project says so and offers Assign to project. Alternative: all of its projects' notes at once. Not taken: a pattern can be in many projects and the column is narrow; one at a time keeps another project's notes from looking like this one's (AT-7.6).

**The Notes button becomes "Edit notes".** Off (the default), notes are read-only and compact: the text and a small "Show in PDF" link. On, both columns get Add, Edit and Delete as before. Turning it off drops a half-written note. Offline the button is hidden, as Draw is. The old "remember Notes open" setting is not carried over; Edit notes starts off. Alternative: keep the label "Notes". Not taken: the notes are always visible now, so the button only edits.

**Narrow screens (phones, an iPad upright) show one list at a time** in a sheet along the bottom, with a button for each list (its name and how many notes are on the page) and "Hide notes" to fold it down to that row. Alternative: both lists in a stack below the pages. Not taken: notes far below a long PDF are not beside the page she is reading. Not checked on a real iPad.

**"Show its notes" is gone** from the project cards on the pattern page; the cards keep Change size.

## 2026-10-29 — Editing a pattern's details and sizes

Product owner feedback, relayed by Dr. Garrett on 2026-10-28 before the folder screens were live: "she can't edit or delete something she's done (or go back and add sizes and such)". Renaming and deleting projects came with "Projects as folders"; clips, notes and drawings could already be edited or removed. Two gaps were left, and Jacob asked for both on 2026-10-29.

**A pattern's title and designer can be changed after upload** (`PATCH /patterns/{id}`; "Edit details" on the pattern page). Fields left out stay as they were; a blank designer clears it. Titles stay unique in her library, exactly as at upload (409 `duplicate_title`); renaming a pattern to its own title is allowed. Alternative: a named transition. Not taken: this is an edit, not a change of state, and matches `PATCH /projects/{id}`. The PDF itself cannot be replaced.

**The size she is cutting can be added, changed or cleared later** (`PATCH /projects/{id}/patterns/{pattern_id}`; "Change size" on each project card on the pattern page, and "Change size…" on a pattern's ⋯ menu inside a folder). The size belongs to the pattern in that one project, so changing it in one project leaves the others alone. `size` is required in the body, so an empty request is a 422, not a silent no-op; null or blank clears it.

## 2026-10-28 — Name corrected to Tailor's Tack; hosted address tailorstack.onrender.com

Outside the backlog: a team request (Jacob, 2026-10-28: "fix the logos so they say Tailor's Tack" and host at https://tailorstack.onrender.com/patterns). Follow-up 28 now covers this name.

**User-facing text says Tailor’s Tack, with a curly apostrophe** like the app's other messages ("couldn’t"). The header wordmark keeps the logo's split colours: "TAILOR’S" in navy, "TACK" in sky. The round logo mark has no lettering, so the favicon, iPad icon and header mark are unchanged. A full logo with the corrected wording is kept in the project's shared design folder.

**Internal names keep "tailors-tac"**: the offline IndexedDB database (`tailors-tac-offline`), the service-worker cache prefix, the mark's file name and the API service `tailors-tac-api`. Alternative: rename them too. Not taken: renaming the IndexedDB database would silently drop every saved offline copy, and renaming the API service would create a second free web service. Nobody sees these names.

**The hosted site moves by renaming the static site in `render.yaml` to `tailorstack`.** Render builds a service's onrender.com address from its name when the service is created, so the existing `tailors-tac` site cannot simply be relabelled; the Blueprint creates a new site instead, and the old one stays up, unmanaged, until someone deletes it in the dashboard. Alternative: a custom domain. Not taken: it costs money and the request names an onrender.com address. The `/patterns` part needs no change: the app already sends `/` to `/patterns`. Cookies are tied to the site's address, so everyone signs in once on the new address; accounts and patterns are unaffected because the API and Supabase do not change. Not verified before the merge: that Render gives this exact address (if the name is taken it may differ).

## Open decisions for the team

**Designer Tags are stored as an ordered JSON list on each pattern, not as a separate tag catalog.** Custom tags are suggested from the signed-in user's active patterns and become reusable when first applied; removing a tag from every pattern removes it from suggestions. Alternative: a normalized, permanent per-user tag catalog with pattern associations. Not taken because no independent tag lifecycle was requested; `GET /patterns/designer-tags` derives suggestions from the metadata already attached to patterns. Built-in presets are available on every PDF. Tags are displayed in selection order and compared case-insensitively for duplicates.

1. *(Answered 2026-10-21: Render's free plan, with Supabase for the database and PDFs. See "2026-10-21 — Hosting on Render". Render provides HTTPS.)* **Where to host,** and how HTTPS is provided. Required before she can use it on her iPad away from home.
2. **Backups** of the `pattern-pdfs` and `sqlite-data` volumes: how often, and where to. When hosted, this means the Supabase database and `patterns` bucket; Supabase's free plan takes no backups we can restore ourselves.
3. **Six acceptance tests from the older draft are not in the revised one:** failed upload recovery, Large Pattern within time T, search with no matches, attaching a note to a clip, position kept after signing out and in, and direct-URL privacy for a clip. Restore them, or confirm they were cut on purpose.
4. **Printing drawings** (team, 2026-10-15: a later follow-up). The product owner said drawings should show when she prints, but the app has no print button, and the browser's own print does not include the drawn pages. Needs its own backlog item.

## 2026-10-15 — Designer Tags integration audit

Reusable tags are fetched across all API pages so the UI does not impose an undocumented 100-tag limit. Designer Tags moves to migration 0010 because current main already owns revision 0007. The upgrade preserves databases created by the old unpublished tags branch instead of requiring a destructive reset. The tag editor is a separate component within the current pattern page so reading-position hooks keep their existing lifecycle.

The optional Codespaces Compose override shares the frontend/backend network namespace to avoid the observed inter-container bridge timeout. Changing host firewall rules was not chosen; the standard deployment topology is retained in docker-compose.yml.


Sign-out navigation belongs to the mutation hook rather than a per-call button callback: guard-driven unmounting can suppress the latter. Saved tags are removed together with pattern data on sign-out to prevent cross-account cached suggestions. The deployment check restarts namespace owners before dependents and matches health states exactly.


## 2026-10-16 — Backlog 4 tags and whole-library search

Clip kinds are freeform tags (`yardage`, `instructions`, etc.), matching AT-4.6; a new fixed kind enum was not introduced. Clip tags use an ordered JSON list, consistent with Designer Tags on patterns. Migration 0011 defaults existing clips to empty tags without replacing their geometry or user files. Designer Tags remain named and edited as before.

The library’s Patterns search matches title, designer, pattern tags, and tags on non-deleted clips. All clips searches those fields plus clip title; its optional tag filter is an exact clip-tag match. Search and filter are ANDed. SQL uses JSON element values rather than serialized JSON to preserve literal quotes, slashes, `%`, and `_`; owner and soft-delete filters are applied before counts and pagination. SQLite JSON functions and PostgreSQL JSON array functions stay in the repository layer. SQLite’s lower() follows existing ASCII case-insensitive title search; no database collation/dependency change was added for Unicode case folding.

Filters live in the URL and reset pagination when changed. Clip tag edits invalidate the shared patterns query prefix, including global clip results and pattern search. The whiteboard loads all clip pages; global search remains server-paginated. Cropped previews load nearby source PDFs on demand, and link back to the source pattern’s Clips view. No unrelated backlog features or dependencies were introduced.

### Story 10 — device connectivity indicator (2026-10-22)

The app header shows a text-labelled offline status whenever the browser emits an
`offline` event or reports `navigator.onLine === false`, and removes it on `online`.
It uses React's `useSyncExternalStore` and native browser events. We deliberately
did not poll the API or introduce a dependency: an offline event represents the
device's connectivity signal, **not** proof that the Render backend is healthy.
Persisted offline reading and server-unavailable handling remain separate Story 10
stages; the indicator does not claim that an offline copy has been saved.

## Story 10 — Complete offline reading copies

- **Choice:** When a signed-in user opens a pattern, save its full PDF, metadata, and all typed notes together in a per-account IndexedDB record. Use the saved record only when network access fails; clear device copies after a successful sign-out.
- **Alternative rejected:** Keep only React/TanStack Query memory, or cache only the currently visible page's notes. Neither ensures other PDF pages and notes remain readable after disconnection.
- **Trade-off:** Browser storage is quota-limited and may be evicted. This stage prepares saved copies and active-session fallback; offline app-shell and session reopening are separate follow-up work and must pass actual iPad Safari acceptance tests.

### Story 10: Versioned application-shell cache (2026-10-22)

**Choice:** Build a dependency-free service worker that precaches Vite's emitted
public frontend assets and PDF.js runtime data, and provides `index.html` for
navigation when disconnected. Generate a fresh service-worker version during
`pnpm build`; register it only in production, which includes Docker/Render.
The service worker never caches `/api/` responses or private PDF uploads.

**Alternative:** Cache every fetch response with a general network-first worker.
**Rejected:** That would risk putting authenticated API responses in a shared
browser cache, while missing the chunks required for offline startup. Private
pattern data remains in the separate, account-keyed IndexedDB layer.

**Limit:** This stage makes the application shell start offline; a fresh tab still
needs a separate, explicitly restricted offline-session/library fallback before
previously opened private patterns can be reopened through the UI.

### Story 10: Read-only offline reopening (2026-10-22)

**Choice:** Store the last verified reader identity (no credentials) and a lightweight
per-account catalog alongside the completed PDF/notes snapshots in IndexedDB.
When the browser cannot reach the network, the route guard recognizes only that
local identity, and the library lists only its completed offline patterns. The
app-shell service worker supplies public assets; API responses stay uncached.
When connectivity returns, TanStack Query rechecks the server's identity. An
online 401 response or successful sign-out deletes the offline identity, catalog,
and PDFs/notes; switching authenticated users also purges the old catalog and
copies. Browser storage may be evicted and its content is available to someone
using the same unlocked browser until the user signs out online.

**Alternatives rejected:** Cache cookies/passwords for offline login, bypass the
auth guard for all users, or enumerate full PDF blobs whenever the library opens.
Those approaches respectively introduce credential risks, expose private content,
or scale poorly to large patterns. Offline mode offers read-only PDFs and notes;
notes, clips, strokes, uploads, and metadata edits still require a server.

**Deployment:** Works with the existing same-origin nginx service worker on
HTTPS (including Render with correct `/api` proxying). A browser smoke test must
still pass on the actual deployed origin and on iPad Safari before Story 10 is
called fully accepted.

### Story 10 follow-up: preserve the reader's state across sign-out and sign-in (2026-10-22)

Manual verification found an acceptance regression in the original Story 10 PR: a sign-out
could discard the active PDF page through the general-purpose "Leave" action, and Draw
mode was deliberately reset when the reader reopened. Passing the offline tests was not
sufficient to cover the session-recovery workflow.

- Signing out **from an open pattern** now saves the current page to the existing reading-position
  API **before** ending the session. A failed page save prevents sign-out and provides a retryable
  error. This does not change the normal navigation confirmation, where the user can choose
  whether to save their place.
- The same verified account returns to the previous pattern after signing back in. A different
  account is sent to its own library; it is never directed to the previous account's private URL.
- Device-local reader preferences now preserve Draw on/off, active drawing tool, pen colour, zoom,
  phone toolbar expansion, and the already-persisted Notes and Clips states. Existing strokes,
  saved notes and clips remain server-owned; successful sign-out continues clearing confidential
  offline PDF and note snapshots under AT-10.5.
- Transient unfinished inputs and per-mount Undo action history remain intentionally non-persistent.
  These are not saved server-side and must not be presented as restored content.
- Added regression tests for the full sign-out/sign-in cycle, a server save failure, and cross-account
  navigation, plus a browser acceptance scenario using a multipage PDF.

### Story 10 follow-up: unfinished Add a Pattern form survives same-tab reauthentication

Manual acceptance feedback also requires that sign-out/sign-in restore the exact page the
reader was on, including Add a Pattern drafts. The authenticated return route is now
allowed for the library, recently deleted patterns, Add a Pattern and open PDF readers;
return navigation is restricted to the same verified account.

While this browser tab is running, the Add a Pattern form retains title, designer,
selected Designer Tags, the unfinished custom-tag input, validation feedback, and
selected PDF File in an in-memory, per-user draft. Successful upload discards that draft.
The PDF is deliberately **not** written to localStorage or IndexedDB, because sign-out
must not leave an unencrypted, persistent copy of an unpublished file on a shared
browser. A full browser reload or process restart clears this draft and is **not**
covered by this behavior; neither are in-progress HTTP uploads.

Additional application-wide state (unsaved note editors, modal positions, whiteboard
interaction/undo history, transient focus and precise scrolling) must be inventoried
and individually tested before asserting pixel-perfect sign-out recovery for all pages.
This is an unresolved acceptance gap, not a completed guarantee.

## Backlog item 7: projects

Covers AT-7.1 to AT-7.8: record each time she makes a pattern (name, size and fabric), and let a typed note belong either to the pattern or to one project. Built 2026-10-22 from the team brief and the acceptance tests; the choices below had real alternatives and are listed for the team and the product owner (follow-ups 29 to 32).

**A project is its own table under a pattern** (`projects`: `pattern_id`, `name`, `size`, `fabric`, `created_at`), reached at `/api/v1/patterns/{id}/projects` (create with 201 and `Location`, list with the standard envelope, `q` over name, size and fabric, `sort` by `created_at` or `name`, and read one). Ownership comes through the pattern, as for clips and notes, so another user's project answers 404 (AT-7.8), and projects follow their pattern into Recently Deleted, back on restore, and away on delete forever (`ON DELETE CASCADE`). Alternative: store makes as a JSON list on the pattern. Not taken: notes need a row to point at.

**Name is required; size and fabric are optional free text.** The story says "a name, size, and fabric description", and AT-7.2 tells makes apart by "a different name, size, or fabric description", so a name is what she sees first. A blank size or fabric is stored as null and shown as "Not recorded", since she may start a project before choosing fabric. Size is free text because sizing differs between designers. Lengths (200, 100, 1,000 characters) are guesses. Alternative: require all three. Not taken because it would block starting a project early; listed as follow-up 29.

**Project names need not be unique.** AT-7.2 allows a second make of Pattern A that differs only in size or fabric. No business rule refuses a project, so no project endpoint answers 409.

**Create and read only: no edit, delete or "finished" state.** AT-7.1 to AT-7.8 ask for none of them, and the constitution forbids widening scope (follow-up 30). Because projects are never deleted there is no soft-delete flag yet; adding one with a named transition endpoint is the constitution's pattern when it is needed.

**A note belongs to a project through a nullable `project_id` on `notes`,** rather than a separate project-notes table. Null means a pattern note (AT-7.4). A project note is still tied to a page (AT-7.5), so the sidebar keeps reading one page at a time. `POST .../notes` takes an optional `project_id`; a project of another pattern answers 404 `project_not_found`. Editing changes only the text, so a note keeps its scope (follow-up 31). `GET .../notes` gains a `project_id` filter for one project's notes (AT-7.6). Migration `0012` adds the column; every existing note stays a pattern note. Alternative: a `scope` enum plus `project_id`. Not taken: the null already says "pattern", and two fields that must agree are a bug waiting to happen.

**The chosen project lives in the URL (`?project=12`)** and is shared by the Projects list and the notes sidebar. A reload or a saved link reopens the same project (AT-7.7); someone else's link shows "Pattern not found", as any other pattern of hers would (AT-7.8). Choosing a project replaces the history entry instead of adding one, so Back still leaves the pattern. Alternatives: React state (lost on reload) or localStorage per pattern (a saved link would not carry it). Not taken.

**The sidebar shows the pattern's notes and the chosen project's, as two labelled lists; another project's notes are never shown as this one's** (AT-7.6). With no project chosen it looks as it did before projects, showing pattern notes only, plus a line saying how many notes on the page belong to projects, so a project note is never silently lost from view. Each list has its own Add button ("Add a pattern note", "Add a note for Linen dress"), so where a new note goes is explicit. Alternative: one Add button with a "for the pattern / for this project" choice. Not taken: one more control in the form for every note, and easy to leave on the wrong setting.

**The Projects list sits on the pattern page above the reader,** with each project's name, size and fabric and a "Show its notes" toggle (pressed state shown in text and underline, not colour alone). A newly saved project is chosen straight away, since the next thing she does is usually write notes for it. Alternative: a separate projects page. Not taken: the product owner works from the pattern, and the notes it controls are on the same page.

**Projects go in the offline copy** with the PDF and notes, so a project note still says which project it belongs to without a connection (Story 10). Copies saved before this change have no projects and read as none until the pattern is opened online again. Projects are read-only offline, as notes are.

**Fix after merge: the notes sheet sits above the reader toolbar.** On iPad-sized screens the Projects list pushes the reader's sticky toolbar further down the page, and until the page is scrolled the toolbar (z-40) lay across the bottom notes sheet (z-20) and covered its Add buttons; CI's AT-10.3 Playwright test caught it on main after PR #27. The sheet is now z-[45], above the toolbar and below dialogs (z-50). Scrolling the page still brings the toolbar up to the top, clear of the sheet. Alternative: move the Projects list below the reader. Not taken: on a long PDF she would have to scroll past every page to reach her projects.

## Story 9: iPad touch and Pencil input

Keep native touch panning and momentum scrolling in the PDF reader instead of adding a custom gesture library. Drawing and clipping keep exclusive pointer handling. Save the final Pencil pointer-up position and finish a stroke when capture is lost; clear the active pointer after release, including eraser gestures. Automated tests supplement, but do not replace, AT-9.1 through AT-9.6 on a real iPad in Safari. No numerical performance guarantee is asserted.

## 2026-10-21 — Hosting on Render

Jacob's Sprint 2 task: host the app on Render, for free. Jacob chose Supabase for the data (2026-10-21) from three options.

**Supabase for the database and PDFs.** Render's free web service has no persistent disk: its files are wiped when it sleeps after 15 idle minutes, restarts or redeploys, so the SQLite file and the PDF volume cannot stay on it. Alternatives: Render's own free Postgres, not taken because it is deleted 30 days after creation; Neon for the database plus Cloudflare R2 for PDFs, not taken because it is two more accounts and R2 is believed to need a card on file; Render alone with data wiped on every sleep, not taken because every account and PDF would vanish within the hour.

**Two new backend dependencies, approved by Jacob's choice.** `psycopg[binary]`, the PostgreSQL driver the constitution already names (`postgresql+psycopg://`). `httpx` moves from a dev dependency to a runtime one, to call Supabase Storage's REST API. Alternative: `boto3` against Supabase's S3-compatible endpoint, which would also work with other S3 hosts. Not taken because it is a much larger, untyped dependency (mypy strict would need stubs) for three calls: upload, download and delete.

**The Supabase store keeps a local cache and still hands out a file path.** Uploads are written to `STORAGE_DIR` first, so the 100 MB check and the clean-up of half-written files work exactly as before, then sent to the bucket. Downloads are kept there too, so `GET /patterns/{id}/file` still uses `FileResponse` with byte ranges. Alternative: stream every download straight from Supabase. Not taken because it would change the `FileStore` interface, the service and the router for no gain at this scale. The cache has no size limit; it is emptied every time the free server sleeps.

**A storage failure is a 503 `file_storage_unavailable`, not a 500.** This includes Supabase refusing a file over its 50 MB free-plan limit (follow-up 33). The host's own error text is logged, not shown, because it names the bucket and paths.

**The frontend is a Render static site that forwards `/api/*` to the backend.** Same origin is required: `onrender.com` is on the Public Suffix List, so two `*.onrender.com` services are different sites, and the `SameSite=Lax` session cookie would not be sent cross-site (Safari blocks third-party cookies outright). Alternative: run the nginx image as a second free web service. Not taken because it would also sleep, use the shared 750 free hours, and need nginx to proxy to an HTTPS host. *Not verified before the first deploy:* that Render's rewrite passes `Set-Cookie`, POST bodies of up to 50 MB, and the `.mjs` PDF.js worker's content type through. The deploy check and a manual sign-in plus upload test this.

**`PostgreSQL` URLs without a driver are read as psycopg 3,** and PostgreSQL connections are checked before use (`pool_pre_ping`), because the hosted database drops idle connections. The backend uses Supabase's Session pooler: the direct address is IPv6-only, and the Transaction pooler does not support the prepared statements psycopg makes.

**The backend test suite also runs against PostgreSQL in CI** (`TEST_DATABASE_URL`), as do the migrations up and down. All 496 tests passed against PostgreSQL 16 when this was built.

## Backlog item 8: back to the source

Covers AT-8.1 to AT-8.3 and AT-8.5. Built 2026-10-26, frontend only: no tables, columns or endpoints. AT-8.4 (a note's exact position) is not built: notes stay page-only, as decided for backlog item 5, and the team agreed returning to the page with the note in the sidebar is enough.

**An explicit "Show in PDF" button, not tapping the clip.** On the whiteboard it is the first button in a clip's options, one Tab from the clip. Tapping a clip already opens its options and dragging moves it, so a tap that jumped would take those away. The library clip cards and each note in the sidebar get the same button. Accessible names add which item and page ("Show in PDF, Collar, page 3"; "Show in PDF, page 3"), keeping the visible words first.

**One jump target for every source, through the existing viewer.** The viewer keeps one target (page plus clip). The whiteboard sets it directly; a library link sets it from `?page=&clip=` on `/patterns/{id}`. Either way the PDF view opens with the clip's page as its starting page and reuses the `scrollToPage` that resuming a reading position uses. A note calls `scrollToPage` the same way Go to page does. Alternatives: a new route such as `/patterns/{id}/clips/{clip_id}/source`, or separate code for each source. Not taken: both add a second way to reach the same viewer state.

**The library link carries the clip id, and the clip is read with the existing `GET .../clips/{clip_id}`.** That keeps ownership-by-404 and never trusts coordinates from a URL. The page also travels in the link, so the PDF opens at the right page while the clip loads, or if it cannot be found ("We couldn't show that clip … This is page 3."). Alternative: put the rectangle in the URL. Not taken: a stale or edited link could outline the wrong spot.

**The link's `page` and `clip` are removed from the address once used** (replace, same path, so "Save your place?" does not appear). Otherwise reloading would jump back to the clip instead of resuming where she was. The existing `?view=clips` link is left as it was.

**The outline stays until she reads on to another page, turns on Clip or Draw, switches to Clips, or jumps again; there is no timer** (team decision on "briefly outlined"). A timed fade could vanish before she finds it and is hard to test; a permanent mark is what the brief rules out. The outline is dashed as well as coloured, and a status line says which clip is shown, so it is not conveyed by colour alone. Focus moves to that line, since the button she pressed is gone.

**A jump does not save the reading position.** It changes the current page, so the existing sign-out, browser-exit and "Save & leave" saves pick it up. Alternative: save on every jump. Not taken: an extra write for no gain, and it would blur the item 6 rule that browsing alone does not move her saved place.

**Known limit:** the clip's area is scrolled into view using the page's shape before that page has loaded (page 1's shape stands in). On a PDF whose pages differ in shape, the outline is placed correctly once the page loads, but the first scroll may land slightly off. Not addressed, to keep the change small.

**Team addition, 2026-10-27: "Back to clips".** After testing, the team asked for a quick way back from the PDF to the clips she was working on; this came from the team, not the product owner, so it is worth confirming with them. The team's choices:

- **Both sources:** from the whiteboard and from the whole-library clip results, since both have "Show in PDF".
- **A button in the PDF toolbar, beside the "Showing …" line, that outlasts the outline.** Looking around the page is the reason for the trip, so it stays while she scrolls, and goes only when she switches views herself (then the board opens as before: no clip open, at the top). Alternative: only while the outline shows. Not taken: it would vanish exactly when she reads on. It is not offered after a reload or from a pasted link, which carry no record of where she came from.
- **"Where she was" means the clip, not a scroll offset.** The whiteboard reopens with that clip's options open, scrolled into view and focused; the library returns to the same results URL (search, tag, page) with that card in view and its "Show in PDF" focused. Alternative: save and restore exact scroll positions. Not taken: clip sizes on the board change as their PDF pages load, so a saved offset can land somewhere else.
- **Returning to the library still asks "Save your place?",** because it leaves the pattern and backlog item 6 asks on every way out. Alternative: skip the prompt for this trip. Not taken by the team.
- **The browser's Back button is unchanged.** A whiteboard jump is not a navigation, so Back still leaves the pattern (after the prompt). Making Back return to the board would mean history entries inside the pattern, reopening item 6's navigation rules.
- **How the library knows where to return:** the library's "Show in PDF" sends its own address and the clip id as React Router navigation state, and "Back to clips" sends the clip id back the same way (read through `lib/clipReturn.ts`, which only accepts addresses under `/patterns`). Both are used once and dropped, so a reload or a later search does not repeat them. "Back to clips" opens the library as a new history entry rather than going Back, because Back cannot carry which clip to bring into view; Back from the library therefore returns to the pattern. Alternatives: `navigate(-1)` plus sessionStorage, or the clip id in the library URL. Not taken: a second store to keep in step, or a URL parameter that outlives the trip.

## 2026-10-28 — Clip sidebar on the whiteboard

Off-backlog: Jacob asked for a Canva-style Clips view, where saved clips sit in a sidebar library and she drags them onto the whiteboard. It changes how the item 3 whiteboard behaves, so it is follow-up 34 for the product owner. Jacob answered the open questions on 2026-10-28:

- **A new clip goes to the sidebar only.** Before, every clip appeared on the board by itself, packed into rows.
- **The sidebar shows only this pattern's clips.** Each pattern keeps its own board; boards still never mix patterns (follow-up 13).
- **A clip goes on the board once.** Placed clips stay in the sidebar, marked "On board" (text and a tick, not colour alone), with no Add button and no drag.
- **"Remove from board" sends it back to the sidebar and keeps the clip.** Delete still deletes the clip everywhere.
- **Existing boards:** clips she had dragged or resized have a saved spot and stay where they are. Clips she never moved had no saved spot (their place was worked out in the browser), so they now start in the sidebar. No migration.

**A row in `whiteboard_items` now means "on the board".** No new column. Alternative: an `on_board` flag on the row. Not taken because a row with no spot has nothing to mean, and the unique (board, clip) constraint already gives "at most once".

**Removing is `DELETE .../whiteboards/{id}/items/{clip_id}` (204), a hard delete of the placement row.** The constitution prefers soft deletes, but the thing deleted is a spot, not her data: the clip itself is untouched and goes back to the sidebar. Alternative: soft-delete the row. Not taken because a removed clip placed again should start fresh at printed size, and keeping dead rows would only need filtering everywhere. Removing a clip that is not on the board is a 404 `clip_not_found`, as reading its spot is.

**Dragging out of the sidebar uses pointer events, not the HTML drag-and-drop API.** It is the same approach as moving clips on the board, including the Safari missed-release handling from PR #20, and it works with a mouse, a finger or a Pencil. HTML drag and drop does not fire for touch in Safari on iPad. On touch screens the sidebar pictures use `touch-action: pan-y`, so swiping up and down still scrolls the list and a sideways drag moves the clip. *Not checked on a real iPad yet.*

**The dropped clip lands at printed size, held at the same point on the picture** as she held its sidebar thumbnail, so it appears under the pointer. A drop outside the board's visible area does nothing.

**"Add to board" puts a clip in the next open spot,** using the same row packing the board used for unmoved clips. This is the keyboard and screen-reader way to place a clip (the drag is pointer-only), and focus moves back to a clip's Add button when it is removed from the board.

**The sidebar search filters in the browser over title and clip tags.** The pattern's clips are already all loaded for the board, so another request would add nothing. Alternative: the library's `GET /clips?q=` search. Not taken because it searches every pattern and returns pages, and the sidebar needs this pattern's clips only.

**On narrow screens (under 768 px) the sidebar folds behind a Show clips button** so the board keeps its width. Noticed, not changed: the page is still capped at 896 px wide (`max-w-4xl`), so on a laptop the board is about 640 px wide beside the sidebar. A wider Clips view would be a separate change.

## 2026-10-28 — Drawings kept in clips

Bug fix asked for by Jacob: a line drawn on the PDF (item 5, Draw mode) vanished from a clip made over it, because a clip stores only its box and is redrawn from the PDF alone. Follow-up 35 for the product owner.

**A clip saves a snapshot of the lines it covers, made when the clip is created.** Jacob chose this on 2026-10-28. Drawing or erasing on the page afterwards does not change the clip. Alternative: draw the page's current lines over every clip (live). It needed no database change, fixed existing clips too, and follows the constitution's "derived values are computed, never stored". Not taken because Jacob wanted a clip to stay as it was made. This is a stored snapshot by product decision, so the column is named `clips.strokes_snapshot` (migration 0013, a JSON list of `{points, color, width}`, default `[]`).

**Clips made before this fix keep an empty snapshot.** No backfill: copying today's lines into an old clip would claim they were there when it was made, which may not be true.

**The backend takes the snapshot, not the browser.** `ClipService.create` reads the page's current lines and keeps those whose box, widened by half the pen's thickness, overlaps the clip. The create request is unchanged, and the browser cannot send lines the page never had. The API does not know the page's height, so half the thickness is allowed on every side: on a portrait page a line that only just misses the box may be kept. The clip's own edges cut off anything outside, so nothing extra is seen, though the screen-reader count ("Drawings in this clip: 2 lines") includes it. The points are copied whole, as fractions of the page, and the browser draws them through the clip's box (`ClipDrawings`), reusing Draw mode's line drawing so thickness and colour match.

**A line still saving when the clip is made is not in it.** Lines save as soon as the pen lifts, so this needs a clip made within a moment of drawing. *Noticed, not handled.*

**Size.** Each clip in a list now carries its copied lines. A line holds at most 10,000 points, so a heavily drawn area makes clip lists larger. Not limited for now; worth watching if the whiteboard gets slow to load.

## 2026-10-28 — Patterns filed under projects

Asked for by Franklin (2026-10-28): "when you add a pattern, you can file it under a project". This changes backlog item 7 as built on 2026-10-22, so it is a team decision awaiting the product owner (follow-up 36). Franklin chose a many-to-many model over two alternatives: starting one make from the upload form (keeps item 7 as built, but a project still holds one pattern) and a project as a folder where each pattern sits in at most one project. He also chose the defaults below. Built in stages: stage 1 is the backend; stages 2 and 3 are the upload form and the Projects page, added to the same PR after Franklin asked (2026-10-28) that "the option to create a project should be visually available on the screen".

**A project belongs to her, and `project_patterns` files patterns under it** (`project_id`, `pattern_id`, `size`, `created_at`, one row per pair). A pattern is filed under a project once; filing it again answers 409 `pattern_already_in_project`. Alternative: allow the same pattern twice in a project, for two sizes. Not taken: nothing asked for it, and the sidebar could not tell the two apart.

**Name and fabric stay on the project; size moves to each pattern in it,** because a bodice and a skirt in one outfit can be cut in different sizes (Franklin's choice).

**A pattern keeps one set of clips, notes and drawings, wherever it is filed.** Editing it from one project changes it in all of them (Franklin's default for "edited separately"). Alternative: a copy of the pattern per project. Not taken.

**Migration `0014` turns each existing project into a project holding just its old pattern, at its old size,** so every project and project note survives. Downgrading keeps the first-filed pattern per project, drops projects that hold none, and turns any other project note into a note about its own pattern rather than losing its text.

**New endpoints under `/api/v1/projects`:** create, list (standard envelope, `q` over name and fabric, `sort` by `created_at` or `name`) and read a project; file a pattern (`POST /projects/{id}/patterns` with `pattern_id` and `size`, 201 with `Location`), list a project's patterns (`q` over title and size, `sort` by `created_at` or `title`), read one, and take one out (`DELETE /projects/{id}/patterns/{pattern_id}`, 204). Edit and delete of a project itself are still not built (follow-up 30).

**`/api/v1/patterns/{id}/projects` keeps its old shape,** now meaning "the projects this pattern is filed under", with `size` being this pattern's size there. Creating there starts a new project holding the pattern. The pattern page and offline copy work unchanged until stage 3; the frontend only renames its type alias to `PatternProjectRead`.

**Taking a pattern out of a project removes the link, not the pattern; that project's notes on it are kept but hidden,** and come back if it is filed again (Franklin's default: "those notes go with it"). The link is a join row, not her content, so it is a hard delete; nothing she wrote is deleted. A project note on a pattern that is not filed under its project is also not found by note id. Alternative: delete those notes. Not taken: soft deletes over hard deletes.

**A pattern in Recently Deleted drops out of its projects and returns on restore;** delete forever removes its links (`ON DELETE CASCADE`), and the project stays, possibly empty, since it may hold other patterns. Before, delete forever removed the pattern's projects too.

**Notes still point at a project through `notes.project_id`.** A note can use a project only if its pattern is filed under it; otherwise 404 `project_not_found`, as before for a project of another pattern.

**Filing at upload will be two requests** (upload, then file) in stage 2, rather than a `project_ids` field on the upload form. Alternative: one multipart request. Not taken: it would couple the upload endpoint to projects, and a failed filing leaves a normal uploaded pattern she can file later.

**Screens (stages 2 and 3).** "New project" is a button on the library screen, beside "Add pattern", and opens the form on a new Projects page (`/projects?new=1`); "Projects" is also in the main navigation. Franklin did not name a screen, so the library was picked as the one she sees first; he can move it. The Projects page lists each project with its fabric and the patterns filed under it, each with its size and a link to the pattern. Alternative: a form inline on the library. Not taken: the library already holds search, two views and the pattern list.

**The upload form has an optional "File under projects" group:** a checkbox per existing project, a "Start a new project" name box, and one "Size you are cutting" box used for every project chosen there. Alternative: a size per chosen project. Not taken: one pattern is usually cut in one size at a time, and more boxes make the form longer. The API already stores a size per project, so a per-project box can be added later. The chosen projects are not kept in the unfinished-upload draft that survives a sign-out; the project list is fetched fresh.

**Filing happens after the upload succeeds, one project at a time.** If one fails, the pattern stays in her library, the others still file, and the library says which project it was not filed under. The pattern page's Projects panel is unchanged: "New project" there still starts a project holding that pattern. Filing an existing pattern under an existing project, editing a project and taking a pattern out of one have API endpoints but no screen yet.

## 2026-10-28 — Projects as folders

Asked for by Jacob (2026-10-28), matching Jira SCRUM-26 "Project/Foldering Redesign": "it needs to flow much like a foldering/filing system, like Google Drive. A project serves as a folder that can store patterns." It reworks Franklin's projects (PRs #27, #28 and #35), so it is a team decision awaiting the product owner (follow-up 37). Franklin's many-to-many model from "Patterns filed under projects" stays as it is; this adds nesting, editing and a Drive-style set of screens on top. Jacob answered the open questions on 2026-10-28; the choices below had real alternatives.

**Folders can sit inside folders (Jacob's choice), through `projects.parent_id`.** Migration `0015` adds it; every existing project stays at the top level. A folder cannot go inside itself or a folder within it: `POST /projects/{id}/move` answers 409 `project_move_cycle`. Alternative: flat folders only. Not taken: Jacob wanted nesting "to stay organized". A project inside another is still a full project, with its own fabric, patterns and notes.

**A pattern can be in many folders, and dragging moves it, like Drive.** Dragging a pattern from one folder onto another moves it there, keeping its size (`POST /projects/{id}/patterns/{pattern_id}/move`); dragging it from All patterns adds it. To keep it in both, she uses "Add to projects…". Alternative: dragging always adds. Not taken: Drive moves, and Jacob asked for Drive. A moved pattern's notes for the old project stay with that project, as when a pattern is taken out (Franklin's rule).

**Every drag has a menu equivalent.** The iPad has no right-click and drags are hard by keyboard, so every folder and pattern has a ⋯ button that opens the same menu as a right-click (Open, Add to projects…, Move to…, Remove from this project, Rename…, Delete…). The folder tree beside the page is where patterns are dropped from All patterns; it is hidden below 1024px wide, where the menus do the same jobs. Whether iPad Safari's touch drag works with these folders has not been checked on a real iPad.

**"Assign to project" on the pattern page opens a window with a tick box per project (Jacob's choice),** with "New project" inside it and one "Size you are cutting" box for the projects added then (the same rule as the upload form). It replaces the old "New project" form on the pattern page. Unticking takes the pattern out of that project only. The pattern page's Projects list and "Show its notes" are unchanged.

**Fabric and size are kept (Jacob's choice)** but moved off the folder tiles: a folder shows its fabric under its name, and each pattern in it shows its size. Folder tiles show what is inside ("2 patterns · 1 folder"), counted on every read (`pattern_count`, `folder_count`), never stored.

**Rename is `PATCH /projects/{id}`** (name and fabric; a field left out stays as it was). Alternative: a named transition. Not taken: renaming is an edit, not a change of state.

**Deleting a folder (Jacob's choice, 2026-10-28):** the folder and every folder inside it go to Recently Deleted for 30 days (`POST /projects/{id}/delete`; migration `0016` adds `projects.deleted_at`). Each pattern in them goes to Recently Deleted too, unless it is also in a project outside them; those stay in her library. The message says which patterns went and which stayed. Alternatives on the decision card: trash every pattern in the folder (would pull patterns out of other projects she is still using), or keep every pattern (Jacob asked for patterns to go to Recently Deleted).

**A deleted folder can be restored from Recently Deleted for 30 days,** under a new "Deleted projects" list (`GET /projects?deleted=true`, `POST /projects/{id}/restore`, 409 `project_not_deleted` for one that is not deleted). Restoring brings back the folders deleted with it. If the folder it was in is still deleted, it comes back at the top level. The patterns that went with it are restored one by one from the pattern list, as before, and show in the folder again when they are. Alternative: restoring the folder also restores its patterns. Not taken: a pattern may have been restored or deleted forever separately since, and the pattern list already has Restore. After 30 days the daily clean-up removes the folder, its links and its project notes; its patterns are not touched.

**A deleted folder's project notes are hidden, and come back on restore,** in the same way as a pattern taken out of a project.

**Screens:** `/projects` shows top-level folders, with New project and View all patterns; `/projects/{id}` shows a breadcrumb (Projects › Sewing › Dresses), the folder's fabric, folders and patterns, with Add patterns and New folder; `/projects/all` shows every pattern in the library inside the Projects section. "Add to projects…" is also on each row of My patterns, by right-click or ⋯. All in the Stitch & Grid style, with no component library.

### 2026-10-29 — Simpler screens after Jacob's localhost check

Jacob, testing PR #37 on 2026-10-29: "the UI has gotten way too confusing". These changes replace parts of the section above.

**The top bar has just Projects, then Add pattern.** "My patterns" left the top bar; the logo, the pattern page's "← My patterns" and "All patterns" in Projects still lead there. While offline, Projects and Add pattern need the internet, so the top bar shows "My patterns" instead and the offline reader still has a way back. Alternative: no links at all offline. Not taken: the logo is the only other route, and it is easy to miss. Read as the main top bar; the buttons at the top of My patterns (Recently Deleted, New project, Add pattern) are unchanged.

**"View all patterns" opens My patterns, and the folder tree holds only folders** (Jacob, 2026-10-29: the tree's own "All patterns" entry was redundant with the button and confusing, since it left the Projects layout). **Earlier the same day the tree's "All patterns" also opened My patterns.** The separate All patterns page inside Projects is gone, and `/projects/all` redirects to `/patterns`. With it goes dragging a pattern from that page onto a folder to add it; patterns are added to folders with a folder's "Add patterns", "Add to projects…" on My patterns, or "Assign to project" on the pattern page. Dragging between folders still moves a pattern.

**Each pattern's icon is a small picture of its first page,** on My patterns and inside folders, drawn in the browser by PDF.js from the pattern's PDF once the row is near the screen (the way clip previews already work). It shows the plain pattern icon until drawn, or if the PDF cannot be drawn. Alternative: the server makes a thumbnail image at upload. Not taken: it needs a new PDF-rendering Python library outside the stack contract, and existing patterns would need a back-fill. Cost of this choice: showing a page of 25 patterns downloads each of their PDFs (cached after the first time). If that proves slow on the hosted site, server thumbnails are the fix to ask about.

**On the pattern page, Designer Tags and Projects fold away,** each to one line with its heading and a summary (the tags, or the project names), so the PDF starts near the top. Both start folded; this browser remembers whether she left each open (`localStorage`, per device). Alternative: always start folded. Not taken: someone working through a project would have to reopen it on every pattern.


## 2026-11-10 — Mobile PDF gestures (Sprint 3 follow-up)

**Two-finger movement remains available while Draw or Clip is active.** One finger belongs to the pen, eraser or clip selection. A second finger cancels that unfinished action, and no new one-finger action starts until all fingers lift. The reader manages two-finger pan and pinch through non-passive touch listeners, because a `touch-none` drawing surface cannot reliably hand an ongoing gesture to native scrolling halfway through it. Alternative: enable native panning on the drawing surface. Not taken: that would let one-finger scrolling compete with drawing.

**Preview a pinch with a compositor transform and commit its zoom only on release.** The page stack keeps its original width and PDF bitmap while the fingers move; one scaled wrapper maintains horizontal/vertical scroll extent and the reader follows the touch midpoint. After release, React updates the stored zoom and PDF.js rerenders at the correct resolution once. Alternative: update React page widths on every `touchmove` and correct scroll in a layout effect. Not taken: changing all page sizes during the gesture caused jumping and flicker on mobile. Pure two-finger panning is handled through the same animation-frame path, without a React render per touch event.

**Treat up to 3% change in finger spacing as panning, not a pinch.** Once an intentional pinch passes that threshold, its zoom remains continuous. Alternative: zoom on every tiny spacing change. Not taken: two fingers moving together naturally drift slightly apart, which made scrolling change the zoom unintentionally. The behavior still needs physical iPhone/iPad Safari verification before merging; jsdom gesture tests and Chromium emulation do not prove mobile Safari performance.

## 2026-11-10 — PDF gesture stabilization and clip layout follow-up

**Use a fixed gesture-start anchor and one compositor transform for two-finger movement.** During a pinch or two-finger pan, the PDF stack translates and scales relative to the geometry measured when the gesture began. Neither the scroll container dimensions nor the document scroll position are changed on each `touchmove`. On release, convert the final visual position to actual scrolling, and rerender the PDF only if the zoom changed. Alternative: resize a spacer and correct `scrollLeft`/`scrollBy` in each animation frame. Not taken: the independent scroll corrections and layout updates caused visible oscillation on mobile Safari. Keep one-finger pen, eraser, and clip capture unchanged. This still requires physical mobile Safari validation.

**Default Clips to List on every opening, with a Whiteboard toggle.** The Product Owner clarification is that clips belong to the source pattern/PDF, not to an individual project. List View reads the existing clips API and opens basic clip details on selection. Whiteboard remains fully available and keeps all saved positions and sizes when hidden. Alternative: remember the last List/Whiteboard choice. Not taken: the user explicitly requested List View to open every time. Richer descriptions and editing controls in the shared clip details panel are a subsequent feature, not part of this UI patch.

**Surface the active project's size directly under the reader's Project selector.** Reuse the existing `EditSizeDialog` and the existing per-pattern/per-project size API. Show the project selector even for a single associated project, because a reader needs to see which project the displayed size belongs to. Alternative: create a second size-editing API or make the displayed value editable without validation. Not taken: both would duplicate established behavior.


## 2026-11-10 — Patch 2: Clip descriptions and PDF-owned notes

**Supersedes the older Backlog 7 note-scope decisions above:** New PDF notes
must be created with a selected project, but all notes are owned by their
original PDF. Switching projects or unfiling a PDF never hides a note, and
permanently deleting the origin project must not erase the note text.
The two-column layout is retained: left shows notes originating from the
currently selected project; right shows other projects' notes and legacy notes
without recorded project information. On narrow screens these remain two tabs.
Each note displays its project-of-creation name, rather than being reclassified
as the new selected project's note when switched.

**Migration 0019** snapshots the existing project name into
`notes.origin_project_name`, leaves legacy null-origin notes intact, and changes
the notes-to-project foreign key from cascade deletion to `ON DELETE SET NULL`.
New notes get both a valid, filed project ID and its origin-name snapshot;
old notes without an origin remain readable but cannot be newly created in
that state. Offline notes remain readable and include their saved origin labels.

Clips remain PDF-owned. A `TEXT NOT NULL` description on each clip defaults
to empty text and has no application-specific character cap. The existing List
and Whiteboard details share one editor; it autosaves after ~500 ms of idle typing
or on blur, shows save progress/errors, and supports retry. The existing clip
rectangle, annotations snapshot, title and board position are unaffected.

The Fabric/materials replacement, project lifecycle checklist and PDF Splitter
are separate follow-on workstreams and are not part of this patch.

## 2026-11-10 — Patch 3: independent pattern materials and automatic offline library

These decisions supersede earlier project-wide Fabric descriptions, hard-unfiling, and
previously-opened-only offline-copy behavior above. They preserve older data; the
historical notes in this document are not descriptions of the current API.

**Every (project, PDF) pair has its own size, ordered materials and material notes.** A
material's name is required; quantity and unit are independently optional free text.
Both PDF reader and project folder edit the same API record. Material lists can be
reordered; empty lists are allowed. Project-wide Fabric editing was retired.

**Migration 0020 protects legacy Fabric values.** For a project with existing PDFs,
its Fabric text becomes the material notes of *each* current association. For a
project with no PDFs, the old text is held internally as `legacy_fabric_pending`
and becomes the first association's notes when a PDF is filed or moved in. That
pending value is not shown as an editable project-level Fabric field. Refiling an
existing association does not overwrite its material notes.

**Unfiling is reversible without showing inactive PDFs.** `project_patterns.active`
controls active project membership, counts and searches. Unfiling sets it false;
refiling restores the size, materials and notes for the exact project/PDF pair.
Moving a PDF retains its old inactive association and restores an inactive
association at the destination, if one exists. Deleting an expired project is
separate from temporarily unfiling.

**Offline library sync is automatic, incremental and lower priority than the PDF
reader.** When the app is online and away from an active PDF reader, the shell
fetches every page of the signed-in user's library, compares per-PDF opaque
`file_revision` tokens and stores complete snapshots (PDF, notes, current project
metadata). Unchanged PDF bytes are reused. The shell refreshes the catalog on
subsequent checks, including removing PDFs deleted from the active library.
The sync yields between items, uses a single download at a time and is cancelled
whenever interactive PDF reading starts or the user signs out. A download failure,
quota rejection or interrupted network must never mark the whole library ready
or overwrite a complete previously saved PDF. The existing offline UI remains;
only a small synchronization/incomplete status is added. Safari is not promised
to continue bulk downloads after the app is closed, and browser eviction remains
possible; ready is reported only after all currently listed PDFs are saved.

**Team review** must explicitly describe the automatic account-wide offline
behavior along with materials changes, since it changes storage and privacy.

## Patch 4 — PDF Splitter (approved 2026-11-11)

- The backend may add `pypdf` solely for extracting/writing PDF pages; source bytes are not rasterized.
- Split either at ascending page boundaries or through explicit inclusive page ranges. Generated titles are `Original Title — Pages n-m`.
- **Keep original:** source PDF, its project associations/materials and all its annotations remain unchanged; new PDFs begin unfiled and receive independent copies of all page-relevant notes, clips, drawing strokes and Whiteboard placements. Overlap and omissions are permitted.
- **Replace original:** every original page must be included exactly once, with no gaps or overlap. Every output inherits active and previously unfiled project associations, size, material notes and independently editable structured materials. All page-relevant annotations and Whiteboard data are transferred with page-number remapping. Only after the outputs are saved and their metadata is successfully committed is the source moved to Recently Deleted; the source's bytes are preserved through the existing recovery window.
- Failure while preparing outputs or committing metadata must leave the source available and clean up output files wherever possible. Account ownership and unique output titles are enforced server-side.

## Backlog item 11: PDFs stay when a project is deleted

Asked for by Franklin (2026-11-11): "When a project is deleted, its associated PDFs should automatically return to the main PDF library rather than being deleted." Acceptance tests are in *Acceptance Tests - Backlog Item 11.md* (AT-11.1 to AT-11.9). This replaces Jacob's rule in "Projects as folders" (2026-10-28), where a deleted folder sent each pattern that was in no other project to Recently Deleted, and answers the second question of follow-up 37 as a team call; follow-up 41 asks the product owner.

**Deleting a project never deletes a PDF.** `POST /projects/{id}/delete` still moves the project and every folder inside it to Recently Deleted for 30 days, but no longer sets `deleted_at` on any pattern. A PDF that was only in that project is simply in no project now, which is how a PDF looks in My library after upload, so "return to the main library" needs no new state, column or migration. Alternative: move the PDFs into a named "Unfiled" folder. Not taken: My library already lists every PDF, filed or not, and nothing asked for such a folder.

**The links to the deleted folders are kept, not unfiled.** A deleted folder already hides its links (its PDFs drop out of counts and lists because the folder is deleted), so restoring the folder within 30 days puts its PDFs back in it with their sizes and materials (AT-11.6). Alternative: set `project_patterns.active` false when the folder is deleted. Not taken: restore would then have to guess which links to turn back on, and links unfiled by hand before the delete would come back too. After 30 days the daily clean-up removes the folder and its links (and their size and materials, which belong to that project, clarification 2) as before; the PDFs are not touched.

**The delete answer lists every PDF that was in the folders as `kept_patterns`; `trashed_patterns` is removed.** It would always be empty now, and a field that is always empty invites a screen to show it. Alternative: keep it, always empty, for compatibility. Not taken: the only client is our frontend, which is regenerated from the OpenAPI schema in the same change. The repository's `filed_elsewhere` query had no other use and is removed.

**Wording.** The confirmation says "The PDFs in it are not deleted: they stay in your library, with their clips, notes and drawings", and the message after names them: "Deleted “Sewing”. “Chloe Dress” and “A-line Skirt” are still in your library." The Deleted projects list on Recently Deleted no longer says to restore a project's patterns separately.

**PDFs that an older project delete sent to Recently Deleted come back (Franklin's choice on the decision card, 2026-11-11).** Migration `0021` restores each pattern that is still within its 30 days and is filed under one of her projects whose `deleted_at` is exactly its own: the old rule set both in one transaction, so the match is exact, and a PDF she deleted herself (its own time) is not touched. A PDF whose title is now used by another PDF in her library stays in Recently Deleted, where Restore asks for a new title, since each title is allowed once; if two such PDFs share a title, the more recently deleted one comes back. Downgrade does nothing, because sending them back would have them deleted in 30 days. Alternatives on the card: leave them for her to restore, or ask the product owner first. Not taken: they would be deleted for good once their 30 days were up.

## 2026-11-06 — Photos become PDFs

Sprint 3 feature 1 (Jacob): "Automatically convert image files to PDF format upon upload." Jacob answered the open questions on 2026-11-06: several photos chosen at once become **one PDF, a page per photo** ("it will blend them all together into one long pdf"), and **only the PDF is kept**, not the photos. Follow-up 42 asks the product owner.

**The server converts, not the browser.** The upload endpoint takes JPG, PNG and HEIC as well as PDF, and the service turns photos into one PDF before storing it; the rest of the app only ever sees a PDF. Alternative: convert in the browser. Not taken: Chrome and Firefox cannot decode HEIC without a large WebAssembly add-on, so the result would differ by browser, and the conversion would be untested by pytest.

**Two backend libraries, approved by Jacob (2026-11-06): Pillow and pi-heif.** Pillow is the standard Python imaging library and writes PDFs itself. pi-heif adds HEIC decoding to Pillow. Alternative: pillow-heif, the same project's full build. Not taken: it also bundles an HEIC encoder we do not need, under a GPL licence; pi-heif decodes only. No PDF library was added: Pillow appends one page at a time to the PDF it is writing.

**What a photo is decided by its contents, not its name or type.** Pillow reads the file's header; only JPEG, PNG and HEIF pass. GIF, BMP, TIFF and WebP are refused, since the feature names only JPG, PNG and HEIC. The error code stays `not_a_pdf` (its message now lists the photo formats) so the upload form's existing field mapping keeps working.

**A PDF is added on its own.** Several files are accepted only if every one is a photo; a PDF sent with anything else answers 422 `pdf_not_alone`. Alternative: merge PDFs and photos together. Not taken: Jacob asked for photos into one PDF, and merging PDFs is a separate feature.

**Page shape:** every page is US Letter wide (8.5 in) and as tall as the photo's shape needs, with no border, so a stack of photos reads as one long, even document. Alternative: each page the photo's pixel size at 72 dpi. Not taken: a 12 MP phone photo would be a 56-inch page. Alternative: fit each photo inside a Letter page with white margins. Not taken: Jacob was told "no white border" and did not object. Photos are stored in the PDF as JPEG at quality 90, and camera rotation is applied so sideways phone photos come out upright. Transparent PNG areas are placed on white.

**Limits.** The 100 MB rule applies to the photos sent, all together (413 `file_too_large`), and then again to the PDF made from them, since HEIC photos can grow when stored as JPEG. A single photo over 50 megapixels is refused (413 `image_too_large`) because decoding one takes about 3 bytes per pixel and the free Render server has 512 MB; a 48 MP iPhone photo is allowed. Photos are decoded one at a time to keep memory flat. There is no limit on how many photos; the 100 MB limit bounds it. Not checked: how long a large batch takes on Render's free CPU.

**A damaged photo** (cut off mid-download, for example) answers 422 `unreadable_image` with the file's name.

**The stored file name** is the first photo's name with `.pdf` (`IMG_1234.HEIC` becomes `IMG_1234.pdf`).

**On the form**, the file box is now "PDF or photos" and lets her choose several files at once. Below it, a numbered list shows the files in the order they will become pages. There is no way to reorder them yet: she picks them again in another order. Alternative: drag-to-reorder. Not taken: not asked for, and it can be added if the order the phone or computer gives proves wrong. The form checks names and types first (a HEIC photo often has no type in Chrome, so its name counts); the server looks inside each file and has the final say.


## 2026-11-11 — Split at upload and simpler wording

Asked for by Jacob (2026-11-11): print from the ⋯ menu; move the PDF splitter into the upload form, with each part given a type and named "Uploaded title - Type"; make the upload form and notes less wordy; stop saying "PDF" everywhere.

**Split at upload.** A "Split file" box on the upload form swaps "What is this?" for a list of parts, each a type (Pattern, Instructions, Projector file, her own types, Other) and one page or range ("4" or "1-3"). The form uploads the whole file, files it under any projects chosen, then calls `POST /patterns/{id}/split` with the new mode `parts`. Each part is named "<title> - <type>" with a plain hyphen, as Jacob wrote it; a type used by two parts also names its pages ("Wrap Dress - Pattern (pages 1-2)"). Parts may leave pages out or overlap. Parts are filed in the whole file's projects, with its size and materials. **Keep original** (ticked by default; Jacob's choice on 2026-11-11) leaves the whole file in the library; unticked, it goes to Recently Deleted. Alternative: a single server request that uploads and splits in one go. Not taken: the existing upload and split endpoints already do each half safely, and a split that fails after upload leaves the whole file in the library with a message saying why, so nothing is lost.

**Split is no longer on the pattern page** ("move" in Jacob's words). The `keep` and `replace` split modes stay in the API but the UI no longer uses them. Follow-up 43 asks whether splitting later is still wanted.

**Print** is in the ⋯ menu on files in My library and in project folders, and opens the file in a new tab to print, as the pattern page's Print button already did.

**"File" instead of "PDF"** in user-facing wording, except where the format itself matters (the upload hint, "not a PDF or a photo", "another PDF reader"). Internal names (`PdfViewer`, routes, API fields) are unchanged.

**Less wordy.** Upload: no subtitle or numbered steps, the file comes first, and Designer Tags and projects sit in a folded "Tags and projects" section (open when coming from a folder or when restored tags are present). Notes: the caption lines under each heading are gone (the page number moved into the heading row), a note no longer repeats its project's name inside that project's own column, and the project picker shows only when the pattern is in more than one project.

**Select several files** (Jacob, 2026-11-11). Delete moved from each library card into its ⋯ menu ("Delete…", same confirmation). Each card has a "Select <title>" checkbox, and a bar above the list acts on the ticked files: add them to existing projects, start a new project with them, or move them all to Recently Deleted after one confirmation. A file already in a chosen project is left as it was. The bulk actions loop over the existing one-file endpoints. Alternative: new bulk endpoints. Not taken: a library page holds at most 25 files, and the loop reports exactly which files failed. Ticks are kept across pages; "Select all on this page" covers only the page shown.

## 2026-11-12 — Print with drawings

Asked for by Jacob (2026-11-12): "when you print a PDF, none of the drawings are included. Can we make it where you press print, a popup says, would you like drawings to be included." It goes a little past Sprint 3 feature 4 (printing), and matches the product owner's 2026-10-09 answer that drawings show when she prints. Follow-up 44 asks her to confirm.

**Print asks every time.** The pattern page's Print button and the Print item in every ⋯ menu open a small window: "Print with drawings", "Print without drawings" or Cancel. "Without" opens the file exactly as before. The question shows even on a file with no drawings, as Jacob described it. Alternative: ask only when the file has drawings. Not taken for now: it needs a request before the window opens, and Safari blocks a new tab that is not opened straight from the click. Listed in follow-up 44.

**The server stamps the lines onto a copy of the PDF.** `GET /api/v1/patterns/{id}/file?drawings=true` returns a fresh copy of the file with every line still showing (erased lines left out) drawn on its page as a vector line, in drawing order, with the same colour and thickness as on screen; a tap prints as a dot. The saved file is never changed, and the copy is not stored (`Cache-Control: no-store`), so a line drawn a moment ago is always in it. It uses `pypdf`, already in the backend for the splitter, so no new library. This replaces the earlier "not in the locked stack" reason for not writing marks into a PDF: that was about changing her original, which this still never does. Alternative: draw each page in the browser with PDF.js and print the pictures. Not taken: lines would be pixels rather than sharp lines, the printed scale could drift (pattern pieces must print at 100%), and an iPad would have to draw every page at once.

**Lines land where she drew them on any page shape.** A point is saved as a fraction of the page as PDF.js shows it: after the PDF's own rotation, inside its crop box. The server undoes the rotation and offsets by the crop box before drawing. Tested for all four rotations and a cropped page.

**A file that can't take drawings answers 422 `drawings_not_printable`,** the same status the splitter uses for a PDF it cannot open, with a message to print without drawings. A file locked only against editing (no password to open it, common for bought patterns) still works when it uses the older RC4 lock. A file with the newer AES lock needs the `cryptography` package, which is not in the locked stack, so for now it gets this error. Adding `cryptography` is a question for the team before it is added. Because Print opens the file in a new tab, that tab shows the error message as plain text; it is rare enough that a nicer page was not built.

**Notes are not printed,** and the window says so.

## 2026-11-18 — Project tabs with their sizes, under the file's title (Sprint 4 item 5)

Backlog: "Allow users to change the selected Size while viewing a PDF, located at the top of the page beneath the project dropdown." Jacob (2026-11-18): typing the size is fine; it must be easy to find and clear which project's size is changing when a file is in several projects.

**Under "Pattern by <designer>", each project the file is in is a tab showing its size ("Winter coat · 16"); the selected tab's size is typed and saved just below it.** Jacob compared seven placements over two concept rounds (toolbar button, project bar, notes column, a dropdown under the title, a "Making this for" card, a path chip, and tabs), tried the toolbar and dropdown versions on localhost, and chose tabs. Why tabs: they are the only option that shows every project's size at once, and the selected tab makes it plain which size is being edited. Alternatives not taken: a dropdown (one size at a time), the pinned toolbar (three rows tall in Draw mode), the notes column (felt hidden).

**The tabs are a real tab list** (`role="tablist"`, arrow keys, Home and End, only the selected tab in the Tab order). Each tab is read as "Winter coat, size 16". Switching tabs sets `?project=`, so the notes columns follow, and opening the file from a project folder starts on that project's tab.

**"+ Add to project" sits after the tabs** and opens the same window as Assign to project. A file in no project shows a one-line hint and that button instead of tabs.

**The tabs are the one place for this file's projects** (Jacob, 2026-12-02). The selected tab holds its size, then a Materials line below it (the same editor as the project folder), and "+ Add to project" adds the file to more projects. The folded "Projects" section beside Designer Tags is removed: it repeated the tabs and looked out of place. Alternative not taken: keeping that section for its per-project cards; every thing it did (size, materials, Assign) is now in the tabs. Files go only into top-level projects (Jacob, 2026-12-02, after seeing subfolders in "Add 1 file to projects"). The Assign window, the library's Add to projects window and a file's Move to… list show top-level projects only, alphabetically, with no indented folders. The Assign window still lists a folder the file is already in, named "(in <parent>)", so it can be unticked; the alternative, hiding it, would leave no way to take the file out from the file page. Dragging a file onto a folder inside a project in the Projects view is unchanged. The coordinator had said Gray planned this picker change; Jacob asked for it here directly.

**The left notes column no longer has its own picker or size line,** so there is one project picker on the page.

**Free text, no backend change.** The size still lives on the (project, file) pair (`PATCH /api/v1/projects/{id}/patterns/{pattern_id}`). If item 1 (Project-Specific Sizing, a teammate's) moves where size is stored, only this control's query and mutation change.

## 2026-12-02 — Opt-in offline downloads (Sprint 4 items 7 and 8)

Backlog item 7: "Make Project Available Offline". Item 8: download single files for offline use, with a green indicator on anything downloaded. Jacob (2026-11-18): opt-in and Spotify-style, the user manages storage, and it **replaces** Patch 3's automatic offline library above. Jacob (2026-12-02): offline, downloaded projects show on the Projects page and can be opened; the circle fills in while downloading and becomes a check inside the ring when done.

**Nothing downloads on its own.** "Make available offline" is in the ⋯ menu of every project and folder, and of every file (My library, inside projects), plus a button on the file page. Once on, it reads "Remove download". The automatic whole-library sync (`useAutomaticOfflineLibrary`) and the save-on-open copy (`useOfflineCopy`) are removed. Why: a library of 100 MB pattern files filled devices (the reason Jacob gave). Alternative not taken: keeping auto-sync with a size cap; it still chooses for her.

**A downloaded project keeps every file in it and in the folders inside it,** and stays up to date while online: a file added later is downloaded, a changed file is downloaded again (same `file_revision` check as before), and notes and project details are refreshed after her edits. A file kept by a project has no "Remove download" of its own; she removes the project's download instead. A file she also chose on its own stays when the project's download is removed. Alternative: only the project's own files, not its folders. Not taken: "make this project available offline" reads as everything in it, and item 4 (Remove folders, a teammate's) may remove folders anyway.

**The circle.** An outline ring that fills clockwise as bytes arrive (a project fills as its files finish), then a check inside the ring once everything is saved. Waiting is a dashed ring; a failed download is an amber ring with "!" and tries again on the next pass. Each state has its own shape and a spoken label ("Downloading, 40%", "Downloaded"), so it does not rely on colour.

**The choice is saved on her account, so it follows her to every device** (Jacob, 2026-12-02: "you do not want to have to select that every single time you swap devices"). `patterns.available_offline` and `projects.available_offline` (migration 0022) hold it. It changes only through named transitions, `POST /api/v1/patterns/{id}/make-available-offline` and `/remove-download` (and the same on projects); a repeat answers 409 `already_available_offline` or `not_available_offline`, which the app treats as already done (another device got there first). The lists take `available_offline=true`. Every device that is signed in and online reads that list, downloads what is on it and deletes what is not, so removing a download on one device removes it everywhere at that device's next check. Changing a choice needs a connection; offline, the menus offer no change. Alternative: keep the list per device only (the first version of this PR). Not taken: Jacob wants one list for the account.

**Sign-out still deletes every download on the device** (Jacob, 2026-12-02: "I want this functionality, but I do not want to jeopardize security"). Signing back in, here or anywhere, downloads her list again by itself, so she never re-picks, but the files are fetched again. Alternative considered: keep the files after sign-out and only forget who is signed in, so the same person signing back in would not re-download. Not taken: the PDFs would stay in the browser's storage on a signed-out device, readable by someone with the device and developer tools.

**Device storage.** IndexedDB `tailors-tac-offline` goes to version 3 with two new stores: `offline-choices` (what she chose) and `saved-projects` (a read-only copy of each downloaded project and its folders). Upgrading from version 2 deletes the copies the old auto-sync saved, so people get their storage back and re-pick what they want; the signed-in identity is kept. Choices and downloads are still cleared at sign-out and when a different account signs in on the device, as before. Alternative: keep old copies. Not taken: nobody chose them.

**Changing a choice needs a connection,** because it is saved on her account. Offline, downloaded files still open; the menus just offer no change.

**Download progress is a small external store read with `useSyncExternalStore`,** not TanStack Query or a state library: it is device-local progress, not server state. What is chosen and saved is read from IndexedDB through a TanStack query.

**Not done:** a storage-used total, and removing everything at once. Not asked for; easy to add if the product owner wants them.

## 2026-12-02 — Sprint clips/readability layout polish

- Keep the single list-based Clips view and existing API. Present its project filter alongside a clear clip count, visually distinguish the project on each card, and make the details affordance visible without adding new controls. Provide a route back to all clips for an empty filtered result.
- On very wide screens, show three library cards and three clip cards per row rather than leaving the two-column layouts underused. Give the PDF's existing two note columns more reading width at 2xl. Mobile and tablet layouts remain unchanged.
- Alternative considered: redesign navigation, make project assignment a new independent card action, or change note grouping. Deferred because those affect established user workflows and require separate Product Owner decisions. No data or API changes.

## 2026-12-02 — Remove folders (Sprint 4 item 4); item 1 already done

Backlog item 4: "Remove the folder functionality to simplify project organization." The product owner said she has no need for folders. This reverses her 2026-11-10 answer that she wanted folders inside projects, and she confirmed she changed her mind. Ownership of items 1 and 4 was confirmed in the team's Jira after an earlier mix-up.

**Item 1 (Project-Specific Sizing & Materials) needs no new work.** Asked 2026-12-02: size and materials stay stored for each project + file pair (Patch 3), as free text, with no totals across a project, and the current UI (the file page's project tabs and each file in a project) stays as it is. Alternative: one size and one materials list for the whole project. Not taken: the product owner wants them per project + file.

**Every folder becomes its own top-level project (migration 0024).** `projects.parent_id` is dropped. A folder keeps its name, its files with their sizes, materials and notes, and its `deleted_at`. Alternatives: merge a folder's files into the project above it, or delete folders and leave their files in My library. Not taken: the product owner chose this one, and nothing is lost. Few folders exist, because she never needed them.

**Names stay as they are,** even when two projects end up with the same name (two "Lining" projects, say). Project names were never unique (AT-7.2). Alternative: rename to "Lining (Winter coat)". Not taken: the team chose to keep names.

**A folder in Recently Deleted becomes its own deleted project there,** restorable on its own until its 30 days are up. Before, a folder deleted with its parent was hidden from Recently Deleted and came back with the parent. Now each one is listed, and restoring one brings back only that project.

**A folder inside a project she made available offline (at any depth) is made available offline itself,** so no file leaves her devices at the next sync. Alternative: promoted folders start not downloaded. Not taken: her devices would delete files she had chosen to keep.

**The folder API is removed outright, not deprecated:** `parent_id` on create (now 422), `POST /projects/{id}/move`, `GET /projects/{id}/projects`, the `top_level` filter, and `parent_id`, `folder_count` and `path` (breadcrumb) on project reads. `ProjectDetailRead` is gone because without `path` it was the same as `ProjectRead`. The delete answer loses `folder_count`. Alternative: keep them for one release. Not taken: the only client is our frontend, regenerated from the OpenAPI schema in the same change, as with `trashed_patterns` in backlog item 11. Moving a *file* between projects (`POST /projects/{id}/patterns/{pattern_id}/move`) stays.

**Tests removed with the feature:** the API, repository and service tests for creating inside a folder, `top_level`, listing folders, the breadcrumb, moving folders and the move-cycle rule (`project_move_cycle`), folder counts, and deleting or restoring a folder together with the folders inside it. The behavior they tested no longer exists. New tests prove the folder API is gone and that delete, restore and Recently Deleted work on single projects.

**Frontend.** The Projects page and the list beside it show every project alphabetically (the list was a folder tree; its open/closed state in `localStorage` key `folder-tree-open` is no longer read). The list beside the page is now labelled "Your projects" and starts with "All projects"; the project grid's list is "Your projects" rather than "Folders". A project page has no "New folder" button, no folder tiles, and a breadcrumb of just "Projects › name". A project's ⋯ menu loses "Move to…", and project tiles can no longer be dragged; a file can still be dragged out of one project onto another, or moved with its own "Move to…", which lists every other project alphabetically. The delete and Recently Deleted wording no longer mentions folders. `projectTree.ts` became `projectOrder.ts` (`byName`), since alphabetical order is all that is left of it. Components keep their names (`FolderTile`, `ChooseFolderDialog`, `useFolderDrop`, `ProjectFolderPage`) to keep this change small; renaming them is a possible follow-up.

**With the project checklist (merged 2026-12-03, migration 0023).** Migration 0024 runs after the checklist's 0023, so each folder already has its own checklist when it becomes a project, and keeps it; a project's tile and page show only its own steps, as before. The checklist entry below was written while folders existed; where it mentions folders, read "projects".

**Offline copies made before this change.** A downloaded project now saves only itself (`chosenId` is its own id). A copy of a folder saved under its parent before the migration is not shown in the offline Projects list and is replaced at the next sync, so no IndexedDB version bump is needed. Alternative: bump to version 4 and clear saved projects. Not taken: it would delete downloads she still wants.

**The e2e spec `project-folders.spec.ts` became `project-delete.spec.ts`** rather than being deleted, because it was the only end-to-end check that deleting a project keeps its files (backlog item 11). Its folder steps were removed. Not yet run against live servers.

**Noticed, not fixed (out of scope):** on this Windows machine the first test in several pattern-page files fails on `main` as well as on this branch, because the first render takes longer than Testing Library's 1-second `findBy` wait (ClipSidebar, PatternProjects, ProjectSizeBar, PatternMarkup, PatternPage, BackToSource, Whiteboard). Under a full parallel run, more tests time out at 5 seconds and pass when run alone. Worth looking at separately, for example by warming up PDF.js in `test_setup.ts`.
## 2026-12-03 — Project lifecycle checklist (built on the default design)

Backlog item brought by Franklin (2026-12-03): "Project Lifecycle Checklist – Implement a checklist to track progress throughout the life of a project. Specific requirements need to be confirmed with the Product Owner." The open questions are follow-ups 45 to 55. **Franklin chose (2026-12-03) to build the default design below without waiting for her answers;** the questions stay open, and anything she answers differently is a change to make afterwards. Alternative: wait for her answers. Not taken: Franklin's call, to keep the sprint moving. Every line marked *assumption* changes if she answers differently. Acceptance tests are in *Acceptance Tests - Project Lifecycle Checklist.md*.

**What "project" means here.** A project is a folder on the Projects page for something she is making. It holds one or more files (pattern, instructions, projector file), each with its own size and materials for that project, and can hold folders inside it. Projects can be deleted to Recently Deleted for 30 days and restored, and can be made available offline. Nothing today records how far along a project is; follow-up 30 (mark a project finished) has been open since 2026-10-22.

**Proposed: one checklist per project, of making steps** (*assumption*, follow-ups 45 and 49). A folder inside a project has its own checklist, and the parent's progress does not count it. Alternative: one checklist per file in the project. Not proposed: a project is "the thing she is making", and a bodice and skirt are usually made as one garment. Alternative: shopping items on the checklist. Not proposed: materials already have their own list per file; ticking them off as bought is a separate question.

**Proposed: a new project starts with a short starter list she can change** (*assumption*, follow-ups 46 to 48): Wash and dry the fabric; Print and tape the pattern; Trace or cut my size; Make a test version; Adjust the fit; Cut the fabric; Sew; Finish seams and hem; Press. She can add, rename, reorder and remove steps in each project. Changes stay in that project; there is no account-wide starting list to edit. Alternative: an editable starting list per account. Not proposed until she asks for it: it needs its own settings screen. Projects that exist before release start with the same starter list, all unticked (*assumption*). The step wording is a guess for her to correct.

**Proposed data shape.** A `project_checklist_steps` table: `project_id`, `text` (required, up to 200 characters, *assumption*), `position`, `done_at` (UTC, null when not done), `removed_at` (soft delete), `created_at`. "Done" is `done_at` not null, so there is no separate flag to keep in step. Progress ("4 of 10 done") is counted on every read and never stored, per the constitution. Steps follow their project into Recently Deleted and back on restore, as its links do, and are removed with it after 30 days.

**Proposed API** (cross-project conventions): `GET /api/v1/projects/{id}/checklist-steps` (standard envelope; `q` over text; `sort` by `position` or `created_at`; `page`, `page_size`), `POST` to create (201 with `Location`), `PATCH /api/v1/projects/{id}/checklist-steps/{step_id}` for the text only, `POST .../{step_id}/complete` and `POST .../{step_id}/reopen` as named transitions (409 `step_already_done` and `step_not_done`), `POST .../{step_id}/move` with a new position, and `DELETE` (204, soft). Another user's project or step answers 404. `ProjectRead` gains computed `steps_done` and `steps_total`.

**Proposed screens.** On a project's page, a "Checklist" section above its files: each step is a real checkbox with its text as the label, so ticking works by tap, mouse and keyboard; done steps are struck through and the checkbox is ticked, so done is not shown by colour alone. Add step, Rename, Move up and Move down (keyboard and iPad friendly, no drag needed), Remove. Each project tile on the Projects page shows "4 of 10 steps done" in words (*assumption*, follow-up 51).

**Not proposed until she answers:** a project status (planned, in progress, finished) or hiding finished projects (follow-up 52); dates on steps or a target date (53); notes on steps (54); steps that open a PDF page (50); ticking while offline (55). Offline, the checklist of a downloaded project would be shown read-only, as notes are.

**Choices made while building** (Franklin's go-ahead, 2026-12-03; each had a real alternative):

- **Folders inside a project get the starter steps too,** as every project does. Cost: a folder used only to organize ("Sewing") shows nine making steps until she removes them. Alternative: only top-level projects start with steps. Not taken: the proposal said each folder has its own checklist, and a folder inside a project is often one garment of an outfit.
- **Every project that already existed gets the starter steps, none ticked** (migration `0023`), including those in Recently Deleted. The migration keeps its own copy of the list so it means the same thing if the list changes later. Alternative: existing projects start empty. Not taken: a checklist that shows up on new projects only would look broken.
- **The starter list lives in the backend** (`app/services/checklist_service.py`, `STARTER_STEPS`); creating a project adds it in the same transaction. The frontend never sends it. `ProjectService` calls the checklist service's `add_starter_steps`, one service using another; neither imports from `app.api`.
- **Removing a step is immediate, with no confirm and no undo.** The row is kept (`removed_at`), so it could be brought back by hand, but there is no Restore screen. Alternative: a confirm panel, or Undo in the message. Not taken: one line of text is quick to add again, and nothing asked for it.
- **Ticking shows at once and then checks with the server;** if the save fails the tick goes back and a message says so. A 409 (`step_already_done` or `step_not_done`, ticked on her other device first) is treated as done, the same rule as "Make available offline".
- **Rename, Move up, Move down and Remove are in each step's ⋯ menu,** like every other item in Projects, so the list stays one tidy line per step. Move up is left out on the first step, Move down on the last. `POST …/move` with a position past the end puts the step last rather than answering an error.
- **The checklist sits on the project's page above its folders and files.** A tile shows "3 of 9 steps done" under what it holds, and shows nothing for a project with no steps. `steps_done` and `steps_total` are counted on every read of a project, never stored.
- **Offline, a downloaded project keeps its checklist, read-only** (✓ or ○ beside each step, and "Ticking steps needs a connection"). Downloads saved before this change say to reconnect to see it.

## 2026-12-03 — Checklist folds away and steps drag into order

Jacob asked (2026-12-03) for the project checklist to be collapsible, "so you can get it out of the way", and for steps to be draggable to change their order more easily.

**Folding reuses the existing `Disclosure` section** (the one Designer Tags uses on the file page): the heading is the button, and "3 of 9 steps done" shows beside it while folded. It starts open, so nobody misses the checklist, and each project's choice is remembered in this browser (`localStorage`, key `tailors-tack:project-checklist-open:<id>`). Alternative: start folded, or one choice for every project. Not taken: an open default shows the feature, and a project she is in the middle of may want it open while finished ones are folded. Alternative: save the choice on the account so every device shares it. Not taken: it is a view preference, like the other folding sections, and needs no backend change.

**Dragging is built on pointer events, with no new library.** Each step has a ⠿ handle on its left; dragging it moves the row with the pointer while the others slide to make room, and letting go saves the new position with the existing `POST …/checklist-steps/{id}/move`. Only the handle starts a drag (`touch-action: none` on it), so tapping a step's words still ticks it and scrolling on the iPad doesn't pick up a step. Alternative: a drag-and-drop library (dnd-kit or similar). Not taken: the stack contract asks before adding dependencies, and one vertical list is small enough to do by hand. Alternative: HTML5 `draggable`. Not taken: it gives no live "make room" preview, and touch support on iPad Safari is less dependable than pointer events.

**Keyboard:** the handle is a button; the up and down arrow keys on it move the step one place, and a screen-reader description says so. Move up and Move down stay in the ⋯ menu too.

**A move shows at once** (`useMoveStep` now updates the cached list before the server answers, using `moveStepTo`, the same rule as the server) and the list is reloaded afterwards, which puts it back if the move failed; a message says so.

## 2026-12-03 — Fix red CI after the project export (SCRUM-32)

CI on main failed after PR #59 at ESLint, so the tests never ran there; run locally they showed two more failures. Fixed together on one branch.

**`zip.test.ts` runs in jsdom.** It asked for the `node` test environment, but the shared `test_setup.ts` patches `Element.prototype`, which Node lacks. The setup already swaps in Node's `Blob`, which is what the ZIP test needs, so the pragma was removed. Alternative: guard the setup (`if (typeof Element !== "undefined")`). Not taken: it would let one file quietly run with a different setup from the other 59.

**Long names are cut by grapheme** (`Intl.Segmenter`) in export file names, as the lint rule suggests. Alternative: `Array.from(name)`, which silences the rule with the old behaviour. Not taken: it can still split an emoji or an accented letter made of two code points in half.

**`?? []` removed** on `clip.strokes_snapshot` and `filed.materials`: the backend schemas declare both as lists that are always sent, and the generated types agree.

**`exportProject` is tested against the MSW fake API**, with only PDF.js (the existing `fakePdf`) and the canvas drawing surface (jsdom has none) replaced. The fake's notes list was corrected to accept the user's projects as `project_id`, as the real API has since projects stopped belonging to one pattern.

**Security bumps** to the first fixed versions or newer: certifi, opentelemetry-api (pulled in by FastAPI) and react-router (`^8.5.3`). The advisories were checked on PyPI and with `pnpm audit`.

**Render.** The "build failed for tailorstack" email (exit status 2) was the frontend build's `tsc` error on `Promise.withResolvers` at the PR #59 merge, already fixed by 9afd973. The "server failure on tailors-tac-api" email is dated 2026-11-30, before migrations 0024 and 0025 existed; both were also checked on PostgreSQL 16 with nested, offline and deleted folders and whiteboard clips, upgrading, downgrading and upgrading again. The cause of the 2026-11-30 exit is not known from here; Render's logs for that date would show it.


## 2026-12-04 — Site walkthrough polish

Jacob walked through the whole site (2026-12-04) and asked for these changes. Each is small and changes no API.

**"Select All"** replaces "Select all on this page" in My library. It still selects only the files on the page shown (25 per page). Alternative: select every file in the library. Not decided; asked of Jacob.

**A new clip starts in the project the file was opened under** (`?project=` in the address, set by opening the file from a project or by choosing one of its project tabs). Opened from anywhere else, it starts as Unassigned. Before, it fell back to the file's first project. The picker on the clip form can still change it.

**"Project is available offline"** now shows in the file page's top-right, where the Make available offline button would be, when one of the file's projects is downloaded. The small line under the title that said the same thing was removed.

**The project checklist starts folded every time a project opens.** This reverses the 2026-12-03 choice (start open, remember per project in this browser). `Disclosure`'s `storageKey` is now optional; the checklist passes none, so nothing is remembered. Alternative: start folded but still remember when it was left open. Not taken: Jacob asked for it not to open every time.

**The file page's back link goes to the project it was opened under** ("← Winter coat"), else to My library as before. It follows the selected project tab. Alternative: always the project the file was first opened from. Not taken for now; offered to Jacob.

**"Signed in as <username>" shows at every screen width**, not only 1280 px and wider, so someone with two accounts can tell which one is open. Phones show the username alone (truncated, full name in the tooltip, "Signed in as" read by screen readers).

## 2026-12-07 — Pattern folders (Sprint 5 feature 1)

The product owner wants one pattern's files (the pattern, its instructions, a projector file) kept together under one name such as "Fall Dress", in the library and in projects (Sprint 5 feature 1, brought by Jacob on 2026-12-07). Jacob approved the plan and its mockups on 2026-12-07.

**"Library" is now "Pattern Library"** in the top bar and as the page heading.

**The word is "pattern folder".** Jacob asked for the upload field to be headed "Pattern Folder", and the same word is used everywhere on screen. In code a file is still a `Pattern` and a folder is a `PatternGroup` (table `pattern_groups`, API `/api/v1/pattern-groups`), so existing names did not change. Alternative: "pattern" for the folder. Not taken: every uploaded file is already called a pattern in code and on older screens, so the word would mean two things. Follow-up 56 asks the product owner.

**Upload stays one file at a time.** The upload form has a "Pattern Folder" field: New pattern folder (with a name), Add to a pattern folder you have, or Just this file (no folder). Inside a folder, "Upload to this folder" opens the form with that folder chosen. Parts of a split file go in the same folder. The title fills in as "Fall Dress - Instructions" until she types her own. Alternatives: upload every file of a pattern at once, or upload first and sort later. Not taken: uploading many at once needs a type and title per file on one form, and upload-then-sort leaves a step she can forget; both can still be done (several uploads into one folder, or "Move to pattern folder…" afterwards).

**Sorting after upload.** A file's ⋯ menu has "Move to pattern folder…" and, inside a folder, "Remove from this folder". Selecting several files offers "Group into pattern folder". A folder's ⋯ menu has Open, Rename…, Add to projects…, Ungroup… and Delete….

**A file is in at most one pattern folder** (`patterns.group_id`, migration 0026). Alternative: a file in several folders. Not taken: one pattern's files belong to one pattern, and it keeps the screens simple.

**Existing files stay loose.** Migration 0026 puts nothing in a folder. Alternative: group existing files by matching titles. Not taken: titles are free text, so a guess could group the wrong files.

**Folder names are unique per account** (409 `duplicate_group_name`). A folder whose files are all in Recently Deleted is hidden, and its name can be used again: creating a folder with that name reuses it, and renaming another folder to that name joins the hidden folder's deleted files to it, so restoring them puts them back in a folder.

**Derived, not stored:** a folder's file count, its file types, and which projects it is in. A folder is in a project when any of its files is filed there. A folder with no files left is removed.

**Projects.** Adding a folder to a project files every file in it there (`POST /api/v1/projects/{id}/pattern-groups`). A file that joins a folder is filed in the projects the folder was in before it joined, so an older file's own projects do not pull in its new folder-mates. Removing a folder from a project unfiles all its files there; removing one file from a folder leaves its projects alone. Inside a project, files in a folder show under that folder's card, and the rest under "Files on their own".

**Sizes, materials, offline and clips stay per file.** Adding a folder to a project can give one size to the files it files. Alternative: one size per folder in a project. Not taken now: it would move data that is per file today. Follow-up 56 asks.

**Ungroup vs Delete.** Ungroup removes the folder and leaves its files in the library and in their projects. Delete sends every file in it to Recently Deleted (each restorable as before) and lists their names.

**Offline** the Pattern Library still shows a flat list of downloaded files.

**Folder previews** (Jacob, 2026-12-08). A folder card shows the first page of one of its files on a small stack of sheets, with a folder badge. The file is the folder's first Pattern file, else its oldest file (`cover_pattern_id`, derived, never stored; project cards work it out from the files filed there). Alternatives: a picture she picks for each folder, or small previews of every file. Not taken: picking needs a new stored choice and a new menu, and several tiny pages are hard to read on a phone. Either can come later if she asks.

## 2026-12-08 — Project dropdown replaces project tabs on the file page

**What changed.** Dr. Garrett pointed out that one tab per project grows too wide once a file is in many projects, so Jacob asked for a dropdown. Under "Pattern by …" there is now a "Choose project" dropdown listing every project the file is in, each option showing its size ("Fall 2026 · 12", "Test · no size"), with "+ Add to project" beside it. One bordered box holds the dropdown and, under a line, the chosen project's size and Materials (Jacob, 2026-12-08). The label says "Choose project" so it reads as a picker; Jacob had floated "Project Editor or Selector". The choice still lives in `?project=`, so the notes columns and the "← <project>" back link follow it.

**A native `<select>`.** Alternative: a custom listbox styled like the old tabs. Not taken: the browser's own dropdown already works with a keyboard, screen readers and touch (iPad shows its own picker), and it needs no new component. The old arrow-key tab handling was removed with the tabs, along with its test; the browser now provides that behaviour.

## 2026-12-08 — Finished projects (Sprint 5 feature 2)

The product owner wants to track what happens when a make is done: its sale price, the day it was finished and photos of it, then mark the project complete, filter projects by Completed / In progress, search them, and see the date and price on a finished project's tile. Jacob picked "build as shown" from mockups (`/mnt/project-files/design/project-completion/`) and asked for the year in the tile date ("Completed Dec. 5, 2026").

**Nothing is required before Mark complete except the day.** Mark complete opens a small window with the completion date (today on her device by default) and the sale price (optional). Alternative: require a price, a date and a photo first. Not taken: not every make is sold or photographed, and blocking Mark complete would get in the way.

**One sale price per project**, in whole cents (`projects.sale_price_cents`, migration 0027), so money is never a float. Alternative: several sold items per project with a total. Not taken: one number keeps the tile and the form uncluttered; follow-up 57 asks the product owner.

**The completion date is a calendar day, not a timestamp**, so it is `completed_on` (a `DATE`), not `completed_at`. The project convention's `_at` suffix is for UTC moments; a day she picks has no time zone, and storing a moment could shift it by a day. **`is_complete` is derived** from `completed_on`; it is never stored.

**Transitions are named POSTs**: `POST /projects/{id}/complete` (409 `project_already_complete`) and `POST /projects/{id}/reopen` (409 `project_not_complete`). Reopen clears the date and keeps the price and photos. `PATCH` edits the price (null clears it) and, only on a complete project, the date (409 `project_not_complete` otherwise, so a PATCH can never complete a project). Alternative: let PATCH set `completed_on` freely. Not taken: that is a state change hidden in a PATCH.

**Future dates are allowed.** Alternative: refuse a day after today. Not taken: "today" differs between her device and the server's UTC clock, and refusing would be a guess at a rule the product owner has not asked for.

**Photos** (`project_photos`, `POST/GET /projects/{id}/photos`, `GET …/photos/{id}/image`, `DELETE …/photos/{id}`) accept JPG, PNG and HEIC, like Upload, and are stored as upright JPEGs scaled to at most 2400 px on the long side, so every browser can show them (Chrome cannot show HEIC) and storage stays small on Supabase's free plan. They live in the same file store as PDFs. At most 20 per project (409 `too_many_project_photos`, a guess). Removing a photo is permanent, after a confirm. Alternative: soft delete with Recently Deleted. Not taken: a photo can be added again from her camera roll, and a second Recently Deleted list would add clutter. Photos stay when a project is deleted to Recently Deleted and are removed with it when its 30 days are up.

**On screen.** A "Finished" section under the Checklist on a project's page, folded by default like the checklist, whose heading says "In progress" or "Completed Dec. 5, 2026 · Sold for $85.00". It holds the sale price (saves when she leaves the box or presses Enter), the completion date once complete, the photos and Mark complete / Mark in progress. On the Projects page, a search box and an All / In progress / Completed switch (server-side `q` and the new `status` filter, kept in the address so Back keeps them). A completed tile shows "✓ Completed Dec. 5, 2026" and "Sold for $85.00" (or "No sale price") in place of its file and step counts; the words carry the meaning, not the green. Jacob had the check badge on the folder icon removed (2026-12-08): it competed with the green offline check. Dates use Associated Press month style (Dec., Sept., March).

**Not included:** photos in Export project or offline downloads (follow-up 57), and sorting by completion date.

## 2026-12-08 — Lock every table against Supabase's Data API

Supabase's security advisor flagged `rls_disabled_in_public` (critical) on the hosted project: Supabase publishes every table in the `public` schema through its Data API (PostgREST), and without Row-Level Security anyone holding the project URL and its anon key could read, change or delete rows. The app never uses that API. The backend connects straight to Postgres as the tables' owner, and PostgreSQL does not apply RLS to a table's owner (unless `FORCE ROW LEVEL SECURITY` is set, which it is not). Neither the anon key nor the project id has ever been in the repo or the frontend bundle.

**RLS on, with no policies, set from `alembic/env.py` after every migration run on PostgreSQL** (Jacob, 2026-12-08). With RLS on and no policies, any role that is not the owner sees no rows and can change none, so the Data API is shut and the app is untouched. Because it runs after every `alembic upgrade head`, including one with nothing to apply, the next deploy locks the existing hosted tables, and a table a later migration adds is locked without anyone remembering to. A PostgreSQL-only test in `tests/test_migrations.py` (run in CI with `TEST_DATABASE_URL`) fails if any table is left unlocked and checks that a non-owner role sees no rows. SQLite has no RLS and is skipped.

Alternatives not taken:
- **A one-time `ALTER TABLE … ENABLE ROW LEVEL SECURITY` in the Supabase SQL editor.** Fixes today only; the next new table would be open again.
- **A numbered migration (0028) listing today's tables.** Same gap for future tables, and every later migration would need to repeat it.
- **Revoking the `anon` and `authenticated` grants.** Those roles exist only on Supabase, so the SQL would need to check for them, and Supabase's default privileges grant them again on new tables. RLS is the fix Supabase's advisor asks for.
- **Turning off the Data API in the Supabase dashboard.** Also works and can be done in addition, but lives outside the repo, so CI cannot check it.
