# Changelog

## [Unreleased]

### Security
- Every database table now has Row-Level Security on (PostgreSQL only), so Supabase's public Data API can no longer read or change data with the project's anon key. It is set after every `alembic upgrade head`, so the next deploy locks the hosted tables and new tables are locked automatically. The app is unaffected because it connects as the tables' owner. No migration number; see DECISIONS "Lock every table against Supabase's Data API".

### Added
- Finished projects (Sprint 5 feature 2): a project's page has a "Finished" section under the checklist with a sale price, photos of the finished make (JPG, PNG or HEIC, stored as JPEG, up to 20) and Mark complete, which asks for the completion date (today by default) and the price. Mark in progress undoes it. A completed project's tile shows "✓ Completed Dec. 5, 2026" and its sale price. The Projects page has a search box and an All / In progress / Completed switch. API: `sale_price_cents`, `completed_on` and derived `is_complete` on projects, `PATCH` for price and date, `POST /api/v1/projects/{id}/complete` and `/reopen`, a `status` filter on the project list, and `/api/v1/projects/{id}/photos` (list, add, image, remove). Migration 0027.
- Pattern folders (Sprint 5 feature 1): keep one pattern's files (pattern, instructions, projector file) together under a name such as "Fall Dress". The upload form has a "Pattern Folder" field (New pattern folder, Add to a pattern folder you have, Just this file); a folder page has "Upload to this folder"; split parts stay in the folder; the title fills in as "Fall Dress - Instructions". Files can be moved in or out from their ⋯ menu, and several selected files can be grouped. A folder can be renamed, ungrouped, deleted (its files go to Recently Deleted) and added to projects, which files all its files there; inside a project, folders show as cards that open to their files. API: `/api/v1/pattern-groups` (list, create, read, rename, add files, remove a file, `ungroup`, `delete`), `/api/v1/projects/{id}/pattern-groups` (add, remove), `group_id` / `new_group_name` on upload, `group_id` and `grouped` filters on the file list, `group_id` / `group_name` on files and `pattern_group_id` / `pattern_group_name` on filed files. Migration 0026 adds `pattern_groups` and `patterns.group_id`; existing files stay out of folders. Folder cards show a first-page preview of the folder's Pattern file (else its oldest file); folders carry a derived `cover_pattern_id`.
- Project checklist (backlog item "Project Lifecycle Checklist", built on the team's default design while the product owner's answers are pending): every project has a checklist of steps, shown on its page above its folders and files. A new project starts with nine starter steps (wash and dry the fabric through press), and every existing project gets them too (migration 0023). Tick and untick steps; add, rename, move up or down and remove them from each step's ⋯ menu. Each project's tile says "3 of 9 steps done". Offline, a downloaded project shows its checklist read-only. API: `/api/v1/projects/{id}/checklist-steps` (list, add, read, rename, `complete`, `reopen`, `move`, remove), and `steps_done` / `steps_total` on every project.
- Offline downloads you choose (Sprint 4 items 7 and 8): "Make available offline" in the ⋯ menu of a project, a folder or a file, and on the file page. A green circle fills in while it downloads and shows a check once it's on the device; "Remove download" frees the space. The choice is saved on the account (`available_offline` on patterns and projects, migration 0022, `POST …/make-available-offline` and `POST …/remove-download`, `available_offline` filter on both lists), so every device she signs in on downloads the same files, and signing out then back in brings them back without re-picking. A downloaded project keeps every file in it and its folders, and stays up to date while online. Offline, the Projects page lists downloaded projects and opens them read-only.
- Project tabs with their sizes (Sprint 4 item 5): under "Pattern by <designer>", one tab per project the file is in, each showing its size ("Winter coat · 16"). The selected tab's size is typed and saved just below (Save or Enter); switching tabs also switches the notes beside the PDF. Below the size, a Materials line edits that project's materials for this file. "+ Add to project" sits after the tabs. Offline, sizes and materials are read-only.
- Print asks "Would you like your drawings included?" on the pattern page and in every ⋯ menu. With drawings, the file prints with her drawn lines on the pages; notes are never printed. `GET /api/v1/patterns/{id}/file` takes `drawings=true` for a print copy (the saved file is unchanged); a file that is locked or damaged answers 422 `drawings_not_printable`.
- Split file at upload: tick "Split file" on the upload form, give each part a type and its pages, and each part is saved as "<title> - <type>", filed in the same projects. "Keep original" (on by default) keeps the whole file too. `POST /api/v1/patterns/{id}/split` gains mode `parts` with `kind`/`kind_name` per range and `keep_original`. The Split button is gone from the pattern page.
- Print is in the ⋯ menu on files in My library and in project folders.
- Select several files in My library: each card has a checkbox, and a bar above the list offers Select all on this page, Add to projects…, New project with these…, Delete… and Clear. Delete moved from the card into its ⋯ menu.

### Changed
- "Library" is now "Pattern Library" in the top bar and on its page.
- The project checklist folds away: its heading is a button with an arrow, and while folded it still says "3 of 9 steps done". It starts open, and this browser remembers each project's choice. Steps can be dragged into a new order by the ⠿ handle on their left (mouse, finger or Apple Pencil), or moved with the up and down arrow keys on that handle. Move up and Move down stay in the ⋯ menu. A new order shows at once and goes back if it can't be saved.
- Folders are removed (Sprint 4 item 4): projects no longer sit inside other projects. Migration 0024 makes every existing folder its own project with its files, sizes, materials and checklist. A deleted folder shows on its own in Recently Deleted, and a folder inside a project made available offline stays available offline. Removed from the API: `parent_id` on create, `POST /api/v1/projects/{id}/move`, `GET /api/v1/projects/{id}/projects`, the `top_level` filter, and `parent_id`, `folder_count` and `path` on projects (and `folder_count` on the delete answer). Deleting or restoring a project affects only that project. On screen: the Projects page and the list beside it show every project alphabetically with no tree, a project page has no New folder button or folder tiles, and a project's ⋯ menu has no Move to… (files still move between projects).
- Files are no longer saved for offline reading automatically, either all at once or when opened. The first load after this update deletes those automatic copies (IndexedDB version 3).
- The project picker and the size line moved out of the left notes column to under the file's title.
- Adding a file to projects (Assign to project, Add to projects in My library, and Move to…) lists only top-level projects, not the folders inside them. A folder the file is already in still shows in Assign so it can be unticked.
- The folded Projects section beside Designer Tags is removed. Its size, materials and Assign to project now live in the project tabs under the title.
- User-facing wording says "file" instead of "PDF" except where the format matters.
- The upload form is shorter: file first, no numbered steps, Designer Tags and projects folded under "Tags and projects".
- The notes columns drop their caption lines, show the project picker only for patterns in more than one project, and name a note's project only under Other notes.

- Photos become PDFs (Sprint 3 feature 1): "Add a PDF" also takes JPG, PNG and HEIC (iPhone) photos. Several photos chosen together become one PDF with a page per photo, in the order shown under the picker; only the PDF is kept. `POST /api/v1/patterns` accepts the `file` field more than once. New errors: 422 `pdf_not_alone` (a PDF sent with other files), 422 `unreadable_image` (a damaged photo), 413 `image_too_large` (a photo over 50 megapixels). Backend adds Pillow and pi-heif.
- Each PDF says what it is: Pattern, Instructions, Projector file or Other. The upload form asks "What is this?" and Edit details can change it; the label shows in the library, in folders and on the pattern's page (`kind` on patterns, `pattern_kind` on filed patterns, migration `0017`).
- Choosing Other lets her name a new type, such as "Fabric chart". The name becomes the PDF's label, and her own types are offered beside Pattern, Instructions and Projector file next time, until no PDF uses them (`kind_name` on patterns, migration `0018`, `pattern_kind_name` on filed patterns, `GET /api/v1/patterns/kind-names`).
- "Upload a PDF here" inside a folder adds a new PDF straight into that folder.
- Projects work like Google Drive folders (SCRUM-26). The Projects page shows folders, which open to show the folders and patterns inside, with a breadcrumb and a folder tree. Folders can sit inside folders. Drag a pattern or folder onto a folder, or use its ⋯ menu or right-click: Open, Add to projects…, Move to…, Remove from this project, Rename…, Delete…. "View all patterns" opens My patterns; the folder tree lists only folders. A folder's Add patterns window picks patterns from the library.
- Each pattern's icon on My patterns and in folders is a small picture of its first page.
- On a pattern's page, Designer Tags and Projects fold away to one line each; the browser remembers which were left open.
- "Edit details" on a pattern's page changes its title and designer (`PATCH /api/v1/patterns/{id}`).
- The size she is cutting can be added, changed or cleared after a pattern is in a project: "Change size" on the pattern page's project cards, and "Change size…" on a pattern's ⋯ menu in a folder (`PATCH /api/v1/projects/{id}/patterns/{pattern_id}`).
- "Assign to project" on a pattern's page, and "Add to projects…" on each pattern in My patterns, open a window to tick the projects it is in or start a new one.
- Deleting a folder moves it and the folders inside it to Recently Deleted (its PDFs stay in the library since backlog item 11). Deleted folders can be restored from Recently Deleted for 30 days.
- New endpoints: `PATCH /api/v1/projects/{id}`, `POST /api/v1/projects/{id}/move`, `/delete` and `/restore`, `GET /api/v1/projects/{id}/projects`, `POST /api/v1/projects/{id}/patterns/{pattern_id}/move`; `GET /api/v1/projects` takes `top_level` and `deleted`; projects have `parent_id`, `pattern_count`, `folder_count`, `deleted_at` and `purge_at`, and one project read has its breadcrumb `path`. Migrations `0015` (`parent_id`) and `0016` (`deleted_at`).
- A "New project" button on the library screen and a Projects page (`/projects`, also in the main navigation) listing each project with its fabric and the patterns filed under it, with sizes.
- The upload form can file the new pattern under existing projects or a new one, with the size being cut.
- Projects can hold several patterns, and a pattern can be filed under several projects (backlog item 7, changed by the team; stage 1, backend). New endpoints: `POST/GET /api/v1/projects`, `GET /api/v1/projects/{id}`, and `POST/GET /api/v1/projects/{id}/patterns`, `GET/DELETE /api/v1/projects/{id}/patterns/{pattern_id}`. Each filed pattern has its own size; name and fabric stay on the project. Migration `0014` turns every existing project into one holding its old pattern.
- Clip sidebar on the whiteboard (off-backlog): the Clips view lists the pattern's saved clips in a "Your clips" sidebar with a search box. Drag a clip onto the board, or press "Add to board"; clips on the board are marked "On board". Each clip's options on the board have "Remove from board", which sends it back to the sidebar without deleting it.
- `DELETE /api/v1/patterns/{id}/whiteboards/{board_id}/items/{clip_id}` takes a clip off the board (204).
- Hosting on Render's free plan: `render.yaml` blueprint for a static site and the API, with the database and PDFs in Supabase. See README, "Hosting on Render".
- The backend runs on PostgreSQL as well as SQLite, and can keep PDFs in a private Supabase Storage bucket (`FILE_STORE=supabase`).
- CI runs the backend tests and migrations against PostgreSQL too.

### Changed
- The upload buttons and form say "Upload" instead of "Add PDF" / "Upload PDF", since photos can be uploaded too: "Upload" in the top bar and library, "Upload your first file", "Upload here" in a folder, and the form's heading and button.
- Deleting a project no longer deletes any PDFs (backlog item 11). The project and the folders inside it still go to Recently Deleted, but every PDF in them stays in My library with its clips, notes and drawings, and goes back into the project if it is restored. The delete answer's `trashed_patterns` field is removed; `kept_patterns` now lists every PDF that was in the folders. Migration `0021` brings back to the library the PDFs an earlier project delete sent to Recently Deleted (still within their 30 days, and whose title is free).
- "My patterns" is now "My library", "View all patterns" is "View all files", "Add pattern" is "Add PDF", and a folder's "Add patterns" is "Add from library".
- Notes are always on show beside the PDF: the project's notes on the left, headed with the project's name, and the pattern's own notes on the right, for the page being read. A "Project" dropdown switches projects; a pattern opened from a folder shows that folder's notes. On phones and an upright iPad, one list shows at a time in a sheet along the bottom, which "Hide notes" folds away. The Notes button is now "Edit notes": notes are compact and read-only until it is on. "Show its notes" on project cards is removed.
- The top bar shows just Projects, then Add pattern ("My patterns" shows there only while offline).
- The pattern page's "New project" form is replaced by "Assign to project".
- Deleting a pattern forever now takes it out of its projects instead of deleting them; the projects stay.
- New clips go to the whiteboard's sidebar instead of straight onto the board. Clips that were never moved on an existing board move to the sidebar too; dragged or resized clips stay where they were.
- The app is now called Tailor's Tack (was Tailors Tac): header, browser tab, loading and "couldn't reach" messages, and nginx's restarting message. The hosted site moves to https://tailorstack.onrender.com.
- The backend container listens on `$PORT` when it is set (Render sets it), and on 8000 otherwise.
- When the PDF storage host fails or refuses a file, the API answers 503 `file_storage_unavailable` instead of a 500.
- README now documents the Tailors Tac branding, complete feature set, architecture, Designer Tags behavior, Codespaces startup, and data-preserving migrations.
- Use React Router's DOM provider so synchronous sign-out navigation is supported consistently in the application and tests.
- Visual refresh, step 1: the app is now called Tailors Tac, with the new logo in the header, as the browser tab icon and as the iPad home-screen icon.
  - Colours come from the logo: navy links, focus outlines and primary buttons (instead of brick red), deep navy text and a pale sky page background. Sky, coral and wash are available as tokens for later steps.
  - Headings use Lexend and body text uses Figtree, both stored in the repo.
- Visual refresh, step 2: shared buttons, fields, alerts and confirm panels.
  - Buttons are taller (44px), more rounded and bolder; Primary is navy, Secondary is white with a border.
  - Text boxes, the notes box and the file picker share one look, with darker borders that are easier to see (3.5:1), a sky focus ring, and a thicker red border on an error.
  - Error messages have a red "!" icon and a soft red background; confirm panels are rounded white cards with a light shadow.

### Security
- Dependencies with published advisories are updated: certifi 2026.11.20 (GHSA-6q48-6c7w-9gw2), opentelemetry-api 1.45.3 (GHSA-xcq7-p3pf-p88h, GHSA-mf5v-w3w3-f6cg), react-router 8.5.3 (GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj).

### Fixed
- CI on main is green again after the project export (SCRUM-32): `projectExport.ts` passes ESLint (cuts long names by whole characters with `Intl.Segmenter`, and drops `?? []` on lists the API always sends), `src/lib/zip.test.ts` runs under jsdom like every other test instead of crashing in the shared setup, and new tests for `exportProject` bring frontend branch coverage back over the 85% gate.
- The test API's notes list accepts one of her projects as `project_id`, as the real API does.
- Drawings now show in clips. A clip made over lines drawn on the PDF keeps a copy of those lines, on the whiteboard, in the clip sidebar and in the library's Clips view. The copy is taken when the clip is made, so later drawing or erasing on the page leaves the clip as it was. Clips made before this fix show no drawings. Migration 0013 adds `clips.strokes_snapshot`, also returned on every clip by the API.
- Notes sheet on iPad-sized screens: the reader toolbar no longer covers the sheet's Add buttons before the page is scrolled (found by CI after projects were added).
- The clips whiteboard fetches every API page instead of silently omitting clips after the first 100.
- Library pagination preserves search and clip filters; search navigation uses the DOM router’s synchronous update path.
- Signing out no longer races authentication guards and unexpectedly returns to the prior protected page after the next sign-in.
- Saved Designer Tags are cleared from the client cache between accounts.
- Reusable tags beyond the first 100 remain available by fetching every API page.
- Designer Tags migration 0010 resolves the old competing 0007 revision and preserves existing tags during upgrades.
- Deployment checks restart the backend before nginx and match the exact healthy state instead of also accepting unhealthy.
- Whiteboard: a clip moved or resized in Safari on a Mac no longer jumps back to its old spot or size after she lets go. When the browser never reports the release, the clip now stays where it was last pulled to, instead of the move being thrown away.
- Whiteboard: a clip dragged twice in quick succession no longer jumps back to where it was one move ago. The board now reloads only after the last of several quick moves has saved, so an early reload can't undo a later move.
- Reading position: an open pattern no longer saves her place on every scroll. In-app navigation saves only when she chooses Save & leave; closing, reloading, or backgrounding the browser also saves the current page so the iPad can resume reliably.
- Reading position: every way out of an open pattern now asks "Save your place?" first, including the header's Pattern Clipper, My patterns and Add pattern links and the browser's Back button. Before, only the back link and Sign out asked.
- Switching to Clips and back to the PDF keeps her on the page she was reading.
- Reading position: Safari/iPad current-page detection uses a narrow center band instead of a zero-height observer line, which is more reliable while scrolling.
- Whiteboard: a clip no longer flashes back to its old size or spot for a moment after it is resized or moved.
- Whiteboard: a clip no longer keeps moving or resizing when the pointer passes over it after a release the browser missed.
- A viewer test that could fail on a slow machine: the fake scroll position is now reported to observers created after a scroll, as a real browser does.

### Added
- Back to the source (backlog item 8): a "Show in PDF" button on a clip's whiteboard options, on each clip in the whole-library results, and on each note in the notes sidebar. A clip opens the PDF view at its page with the clipped area brought into view and outlined (dashed) and "Showing “Collar” on page 3." announced; the outline goes when she reads on to another page or turns on Clip or Draw. A note brings its page into view. Library links carry `?page=&clip=`, used once and then removed from the address. No API changes.
- Back to clips (team addition to item 8): after "Show in PDF", a "Back to clips" button in the PDF toolbar returns to where she was. From the whiteboard, the board reopens with that clip's options open, scrolled into view and focused. From the library results, she returns to the same search, filter and results page with that clip's card in view and focused (after "Save your place?", as every way out of a pattern asks). The button stays while she looks around the PDF and goes when she switches views herself.
- Projects (backlog item 7): record each time you make a pattern, with a name, size and fabric description, in a Projects list on the pattern. A pattern can have any number of projects.
- Notes can belong to the pattern or to one project. Choosing a project shows its notes in the sidebar beside the pattern's own notes, each with its own Add button; another project's notes are never shown as this one's. The chosen project is kept in the address (`?project=`), so a reload or saved link reopens it.
- Projects are saved in the offline copy with the PDF and notes, and are read-only while offline.
- API: `POST/GET /api/v1/patterns/{id}/projects`, `GET /api/v1/patterns/{id}/projects/{project_id}`; notes take an optional `project_id` and the notes list a `project_id` filter. Migration `0012`.
- Backlog 4: persisted clip tags with accessible add/remove/save editors on the whiteboard and the whole-library Clips view; migration 0011 preserves existing data.
- Search the whole library by title, designer, Designer Tags, or clip tags. The All clips view searches clip titles too and supports an exact clip-tag filter across patterns, combined with search and pagination.
- Lazy cropped PDF previews and source-pattern links for library-wide clip results.
- API, UI, migration, and end-to-end regressions for tag persistence, whitespace, literal tag search, cross-pattern filtering, paging, and ownership privacy.
- Optional Codespaces Docker Compose override for inter-container bridge timeouts, with the API port still unpublished.
- Designer Tags for PDFs.
  - Select preset tags or add custom tags while uploading, then edit them on a pattern's detail page.
  - Tags are visible in the library and can be reused on other patterns in the same account.
  - Backend: patterns persist their tags; `GET /api/v1/patterns/designer-tags` lists reusable tags and `PUT /api/v1/patterns/{id}/designer-tags` replaces a pattern's tags. Migration `0007` adds the JSON tag list.
  - Tests cover upload, editing, reloading, reuse, and per-user privacy.

- Drawing on the PDF (backlog item 5, AT-5.6 and 5.7).
  - A Draw button in the PDF viewer turns on draw mode: Pen, Eraser, a Colour picker (the system colour wheel on the iPad and Mac) and Undo. A finger, an Apple Pencil or a mouse draws.
  - Her lines show over each page whenever she opens the pattern, sharp and in place at every zoom level. Each line saves when the pen lifts.
  - The eraser removes any line it rubs over. Undo takes back the last line, or brings back everything one sweep of the eraser removed.
  - In draw mode, Previous and Next arrows beside the page number move through the pattern, since a finger on a page draws instead. A page taller than the screen is shown a screenful at a time.
  - On a phone, the app header scrolls away, Go to page and zoom fold behind a More button, and the viewer's toolbar is more compact.
  - Failed saves, erases, undos and loads each say what went wrong; a page's drawings can be loaded again with Try again.
  - Tests for every state of draw mode, drawing, dots, colour, ignoring a second finger, cancelled lines, erasing (including fast sweeps), Undo of both kinds, every failure, and the page arrows. The smoke test draws a line and finds it after a reload.
- Markup backend: drawing on the PDF (backlog item 5, AT-5.6 to 5.8).
  - `/api/v1/patterns/{id}/strokes` with list (`page_number`, `sort`, `page`, `page_size`), create, erase (`DELETE`, soft) and `POST .../{stroke_id}/restore` to undo an erase (409 `stroke_not_erased` if it was never erased).
  - Each line stores its points as fractions of the page, its colour (`#rrggbb`) and its thickness, so it stays in place at any zoom. The uploaded PDF is never changed.
  - Migration `0009` adds the `strokes` table. Lines are hidden while their pattern is in Recently Deleted, come back with it, and are removed when it is deleted forever.
  - Tests for every endpoint and its errors, ownership, the page filter, sorting and paging boundaries, the limits on points, colour and thickness, and erase and restore.
- Notes in a sidebar (backlog item 5).
  - A Notes button in the PDF viewer opens a sidebar with the notes for the page she is reading. It follows her as she scrolls or jumps to a page. On narrow screens, such as an iPad held upright, it is a sheet along the bottom.
  - Add a note to the current page, edit its text, or delete it (asks first). Each note holds up to 2,000 characters, and line breaks are kept. While she writes, the sidebar stays on that note's page.
  - Loading, empty, failed-with-Try-again, and "first 100 of N" states. Everything works by keyboard; Escape cancels.
  - Backend: `/api/v1/patterns/{id}/notes` with list (`page_number`, `q`, `sort`, `page`, `page_size`), create, read, edit (`PATCH`, text only) and delete (soft); migration `0008` adds the `notes` table. Notes are hidden while their pattern is in Recently Deleted, come back with it, and are removed when it is deleted forever.
  - Tests for every endpoint, its errors, ownership, the page filter, search, sorting and paging; every state of the sidebar, following the page, adding, editing and deleting, both validation rules, and failed saves. The smoke test adds a note and finds it after a reload.
- Pick up where I left off (backlog item 6).
  - Each pattern remembers the last PDF page viewed and reopens on that page, including when the same account opens it on another device.
  - Reading positions are stored per pattern, so different patterns and different users keep separate positions.
  - Backend: `PUT /api/v1/patterns/{id}/reading-position`; migration `0007` adds `patterns.last_viewed_page`.
  - The PDF viewer saves a page only when the current page changes and does not overwrite the saved position merely because the viewer closes.
  - Tests cover saving and replacing a position, ownership/privacy, reopening on the saved page, and keeping positions separate by pattern and user.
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

## 2026-10-15 — Designer Tags integration audit

- Integrated Designer Tags with current notes, drawing, and reading-position features.
- Fixed reusable tags disappearing beyond the first 100 and added regression/browser coverage.
- Resolved competing migration 0007 revisions with a data-preserving 0010 upgrade.
- Added an optional Codespaces Docker configuration for inter-container bridge timeouts.

- Fixed sign-out navigation and cleared saved tags between accounts, with a delayed-response regression test.
- Made deployment restart checks ordered and health-state matching exact.

## 2026-10-26 - Story 9 iPad reading and Pencil input

- Enable native touch panning and momentum scrolling in the PDF reading area.
- Suppress Safari touch callouts during clipping; accept pen and touch pointer input.
- Preserve the final Pencil stroke position and handle lost pointer capture.
- Add a regression test for the final saved Pencil position. Real iPad Safari acceptance testing remains pending.
