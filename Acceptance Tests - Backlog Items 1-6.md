# Pattern Clipper: Acceptance Tests for Backlog Items 1–6

Prepared from *Pattern Clipper: Team Brief*, pages 1–2, and *Pattern Clipper: Writing User Stories*, page 1.

These are manual acceptance tests for the deployed app, not results of an executed test run. Each Then statement must be observable and pass or fail. Tests follow the backlog's priority order. Error messages below describe meaning, not required wording.

## Test setup and unresolved inputs

- Use two separate test accounts, **Sewist A** and **Sewist B**, with separate browser sessions. Neither account may access the other's library, PDFs, clips, or notes.
- **Desktop** means a desktop browser with a mouse. Record the browser/version used. **iPad** means Safari on an iPad; record the device and OS version. Both devices use the deployed app.
- Obtain two real pattern PDFs from the product owner: **Pattern A** and **Pattern B**. Record their filenames, page counts, sizes, and actual title/designer metadata. Assign both to Sewist A; upload a separate copy under Sewist B for privacy checks.
- Identify Pattern A's cover, yardage region, and an instruction step; record their page numbers and visible landmarks. Identify Pattern B's yardage region. Use these as the named regions below. They must come from the real files, not invented sample pages.
- Designate the product owner's largest supported real file as **Large Pattern**. Record its actual size/page count and agree on a first-page loading limit **T** and test connection conditions. The guide's 40 pages, 30 MB, and 5 seconds are examples, not approved requirements.
- Select two distinct valid page numbers **P** and **Q** in Pattern A and a valid page **R** in Pattern B. Record them before execution.
- Use the test tags `yardage` and `cover` on clips, and `test-pattern` on Pattern A. These are test-entered labels, not claims about the owner's files.

Run tests independently or restore their preconditions between tests. Tests requiring missing fixtures or an unresolved policy are **Blocked**, not Pass. For each test, record Pass/Fail/Blocked, actual result, browser/device, and evidence such as a screenshot or defect link.

## 1. Accounts and a private library

**Story:** As a sewist, I want my own account and pattern library so my purchased patterns stay private.

### AT-1.1 — Create an account
**Device:** Desktop.

**Given** I am signed out and have credentials that meet the app's stated account requirements and have not been registered,  
**When** I complete sign-up and any required verification,  
**Then** I can access my account's library, and it contains no other user's patterns.

### AT-1.2 — Sign in and sign out
**Device:** Desktop; repeat sign-in/sign-out in Safari on iPad.

**Given** Sewist A has an account and owns Pattern A,  
**When** I sign in as Sewist A,  
**Then** my library includes Pattern A.  
**When** I sign out and revisit the library or Pattern A's saved address,  
**Then** I must sign in before I can view the library or PDF.

### AT-1.3 — Reject incorrect credentials
**Device:** Desktop.

**Given** Sewist A has an existing account and I am signed out,  
**When** I attempt to sign in with that account and an incorrect password,  
**Then** I see a sign-in failure message and cannot access its private library.

### AT-1.4 — Upload a PDF with its metadata
**Device:** Desktop.

**Given** I am signed in as Sewist A and Pattern A has not been uploaded to this account,  
**When** I upload the real Pattern A PDF and enter its recorded title and designer,  
**Then** my library lists the pattern with the entered title and designer, and I can open its PDF.  
**When** I reload the app and sign in again if required,  
**Then** the uploaded pattern and its title/designer remain available.

### AT-1.5 — Keep libraries and direct PDF access private
**Device:** Desktop with separate sessions for A and B.

**Given** Sewist A owns Pattern A and Sewist B owns a separate pattern,  
**When** I sign in as Sewist B and view my library,  
**Then** I see B's pattern and no pattern owned by A.  
**When** I open A's saved pattern-card address and any PDF address exposed by the app,  
**Then** access is refused without displaying A's PDF, title, designer, clips, or notes.

### AT-1.6 — Handle a failed upload
**Device:** Desktop. Proposed recovery behavior; confirm at refinement.

**Given** I am signed in as Sewist A and begin uploading Large Pattern,  
**When** the connection drops before the upload completes,  
**Then** the app does not report a successful upload or present an incomplete PDF as ready to read.  
**When** the connection returns and I retry the upload,  
**Then** I can complete the upload and open the resulting PDF.

## 2. View a pattern

**Story:** As a sewist, I want to read an uploaded pattern in the browser so I don't need another app.

### AT-2.1 — Read the uploaded PDF
**Device:** Desktop; repeat basic viewing in Safari on iPad.

**Given** I am signed in as Sewist A and Pattern A is uploaded,  
**When** I open it in the app and view the recorded cover, yardage page, and instruction page,  
**Then** the pages display inside the browser, in the source PDF's order, with the same text, numbers, and diagrams as those source pages; no separate reader is required.

### AT-2.2 — Open a large real pattern
**Device:** Desktop.

**Given** Large Pattern is uploaded, has no saved reading position, and the agreed connection conditions and limit T are recorded,  
**When** I open it and time from the open action until page 1's text and diagrams are displayed,  
**Then** page 1 is displayed within T and its content matches the source PDF.  
**When** I navigate to its final page,  
**Then** that page also displays with the source content intact.

**Blocked until:** A real Large Pattern, connection conditions, and T are supplied.

### AT-2.3 — Zoom and scroll
**Device:** Desktop.

**Given** Pattern A is open on its recorded instruction page,  
**When** I zoom in and then zoom out using the viewer's controls,  
**Then** the instruction text and diagrams become larger and then smaller without disappearing or changing content.  
**When** I scroll forward to the next page and back,  
**Then** I see the corresponding source pages in order.

### AT-2.4 — Jump to a page
**Device:** Desktop.

**Given** Pattern A is open and P is a recorded valid page number,  
**When** I enter P in the page-navigation control,  
**Then** the viewer displays PDF page P and its page indicator reports P. Use PDF page order, not a number printed inside the pattern.

### AT-2.5 — Reject an invalid page number
**Device:** Desktop. Proposed validation behavior; confirm at refinement.

**Given** Pattern A is open on page P and has N pages,  
**When** I separately attempt to navigate to `0`, `N + 1`, and `abc`,  
**Then** each entry is rejected with visible feedback, no nonexistent page is shown, and the viewer remains usable on page P.

## 3. Clip a region

**Story:** As a sewist, I want to draw a box on a page and save it so the parts I need are one click away.

### AT-3.1 — Save a named clip
**Device:** Desktop with a mouse.

**Given** Pattern A is open on the recorded yardage page,  
**When** I drag a box around the yardage region and save it with the title `Yardage`,  
**Then** Pattern A's card contains a clip titled `Yardage` showing the selected region, including its selected table headings and values, without content from another page.  
**When** I reload the card,  
**Then** the clip is still present with the same title and content.

### AT-3.2 — Save an untitled clip on another page
**Device:** Desktop with a mouse.

**Given** Pattern A is open on its cover page,  
**When** I select a cover region and save without entering a title,  
**Then** saving succeeds and the cover clip is visible alongside the yardage clip on Pattern A's card. No specific default title is required by the brief.

### AT-3.3 — Keep clips with their own pattern
**Device:** Desktop.

**Given** Pattern A has cover and yardage clips and Pattern B has a yardage clip,  
**When** I open each pattern card,  
**Then** A's card shows A's clips and B's card shows B's clip, with none placed on the other card.

### AT-3.4 — Rename and delete a clip
**Device:** Desktop.

**Given** Pattern A has a clip titled `Yardage`,  
**When** I rename it to `Fabric requirements` and reload the card,  
**Then** the new title persists and the clipped image is unchanged.  
**When** I delete that clip, complete any confirmation the app provides, and reload the card,  
**Then** the clip is absent while Pattern A's PDF and its other clips remain available.

### AT-3.5 — Prevent another user from viewing a clip
**Device:** Desktop with separate sessions.

**Given** Sewist A has saved a yardage clip from Pattern A,  
**When** Sewist B attempts to open A's card or a direct clip address, if the app exposes one,  
**Then** the app refuses access and does not show the clipped image or its title.

## 4. Tags and search

**Story:** As a sewist with many patterns, I want to tag and search so I can find things across my whole library.

### AT-4.1 — Tag patterns and clips
**Device:** Desktop.

**Given** Sewist A owns Patterns A and B and each has a yardage clip,  
**When** I add `test-pattern` to Pattern A and `yardage` to each yardage clip, then reload,  
**Then** those tags remain associated with the selected pattern and clips.

### AT-4.2 — Search by pattern title
**Device:** Desktop.

**Given** Patterns A and B have distinct recorded titles,  
**When** I search my library using Pattern A's full title,  
**Then** the results include Pattern A and exclude Pattern B when B has no matching title, designer, or tag.

### AT-4.3 — Search by designer
**Device:** Desktop.

**Given** I have recorded the designer of each pattern in my library,  
**When** I search using Pattern A's designer name,  
**Then** all of my patterns with that designer are returned, and patterns with no matching title, designer, or tag are excluded.

### AT-4.4 — Search by tag
**Device:** Desktop.

**Given** only Pattern A has the tag `test-pattern`,  
**When** I search the library for `test-pattern`,  
**Then** Pattern A is returned and untagged, otherwise nonmatching patterns are excluded.

### AT-4.5 — Filter clips across patterns
**Device:** Desktop.

**Given** Patterns A and B each have a clip tagged `yardage`, and Pattern A also has a clip tagged only `cover`,  
**When** I filter my library's clips by `yardage`,  
**Then** both yardage clips appear, each identifiable with its source pattern, and the cover-only clip does not appear.

**Assumption to confirm:** Clip kind is represented by a tag; if the product owner intends a separate kind field, apply the same expected result using that field.

### AT-4.6 — Show no matches and recover
**Device:** Desktop.

**Given** no item in my library has `no-match-8675309` in its title, designer, or tags,  
**When** I search for that value,  
**Then** I see an empty result set with an indication that nothing matched.  
**When** I clear the search and any active filters,  
**Then** my library's patterns are visible again.

### AT-4.7 — Exclude another user's matches
**Device:** Desktop.

**Given** only Sewist B owns an item with the unique tag `b-private-8675309`,  
**When** Sewist A searches for that tag or applies it as a clip filter,  
**Then** no item owned by B, including its title or clipped image, appears.

## 5. Notes pinned to a page

**Story:** As a sewist, I want to leave notes on specific steps so I remember what worked last time.

### AT-5.1 — Pin a note to an instruction step
**Device:** Desktop for creation; Safari on iPad for reading.

**Given** Pattern A is open on its recorded instruction page,  
**When** I place a note beside the recorded instruction landmark, enter `Try this step before attaching the sleeve`, and save,  
**Then** a note marker appears at the selected spot and I can read the saved text.  
**When** I open the same pattern and page as Sewist A in Safari on iPad,  
**Then** the note is present beside the same instruction landmark and its text is accessible.

### AT-5.2 — Keep the note anchored while reading
**Device:** Safari on iPad.

**Given** the AT-5.1 note exists on Pattern A,  
**When** I zoom, scroll away and back, and rotate between portrait and landscape,  
**Then** the note marker stays beside the same instruction landmark, and opening it displays the saved text; it does not move to a different instruction or page.

### AT-5.3 — Attach a note to a clip
**Device:** Desktop.

**Given** Pattern A has a saved yardage clip,  
**When** I attach the note `Check fabric width before buying` to that clip and save,  
**Then** the note is accessible from that clip and appears in Pattern A's list of notes.  
**When** I reload the card,  
**Then** the note's text and association with the clip remain.

**Open detail:** The brief does not define the exact PDF pin position for a clip-attached note. Confirm that placement before accepting a test for its exact position in the reader.

### AT-5.4 — Edit a note
**Device:** Desktop for editing; Safari on iPad for verification.

**Given** the pinned note from AT-5.1 exists,  
**When** I change its text to `Attach the sleeve after checking the fit` and save, then reopen the page on iPad,  
**Then** the updated text appears at the same instruction landmark and the old text is no longer displayed.

### AT-5.5 — Delete a note
**Device:** Desktop for deletion; Safari on iPad for verification.

**Given** Pattern A has a pinned note and a separate clip-attached note,  
**When** I delete the pinned note and reopen the pattern on iPad,  
**Then** its marker and text are absent, including from the pattern card's note list, while the other note, clip, and PDF remain.  
**When** I separately delete the clip-attached note and reload,  
**Then** that note is absent and its clip remains.

### AT-5.6 — Keep notes private
**Device:** Desktop with separate sessions.

**Given** Sewist A has a note on Pattern A,  
**When** Sewist B tries to view A's pattern or a direct note address, if exposed by the app,  
**Then** access is refused and the note's text and underlying PDF are not displayed.

## 6. Pick up where I left off

**Story:** As a sewist, I want a pattern to reopen where I stopped so I can come back after a few days.

### AT-6.1 — Resume on the same device
**Device:** Safari on iPad.

**Given** Sewist A has Pattern A open,  
**When** I navigate to page P, allow the agreed reading-position save interval to pass, close the pattern, and reopen it,  
**Then** the viewer opens on page P without my having to navigate there.

### AT-6.2 — Resume across devices in both directions
**Device:** Desktop and Safari on iPad, online, with sequential use.

**Given** I am signed in as Sewist A on both devices,  
**When** I view Pattern A on page P on desktop, allow its position to save, close it, and open it on iPad,  
**Then** it opens on page P.  
**When** I move to page Q on iPad, allow its position to save, close it, and reopen it on desktop,  
**Then** it opens on page Q.

### AT-6.3 — Keep positions separate for each pattern
**Device:** Safari on iPad.

**Given** Sewist A has viewed Pattern A at P and Pattern B at R and both positions have saved,  
**When** I reopen Pattern A and then Pattern B,  
**Then** Pattern A opens at P and Pattern B opens at R.

### AT-6.4 — Preserve the position after signing out and returning later
**Device:** Safari on iPad.

**Given** Sewist A has saved Pattern A's reading position at P,  
**When** I sign out, close Safari, and return after three days to sign in and open Pattern A,  
**Then** it opens at P.

The three-day interval is a concrete test of “after a few days,” not a proposed maximum retention period. Record actual elapsed time; do not claim this test passed from an immediate reopen.

### AT-6.5 — Keep reading positions private and independent
**Device:** Desktop and Safari on iPad.

**Given** A and B each own a separate uploaded copy of the same source PDF, A's saved page is P, and B's saved page is Q,  
**When** each user signs in separately and opens their own copy,  
**Then** A opens at P and B opens at Q.  
**When** B attempts to open A's pattern address,  
**Then** access is refused and A's PDF is not displayed.

## Product-owner decisions to record before acceptance

1. Which actual PDFs should be used, and which represents the largest supported file? What are the supported size/page limits, connection conditions, and first-page loading limit T? (AT-1.6, AT-2.2)
2. Which desktop browser/version and iPad/Safari version must be supported? What sign-up fields and verification steps are required? (Setup, AT-1.1)
3. Confirm failed-upload recovery and invalid-page behavior proposed above. Are title and designer required, and what should happen for non-PDF or damaged files? Add specific validation tests after those policies are agreed. (AT-1.4, AT-1.6, AT-2.5)
4. Are searches exact or partial, are they case-sensitive, and are clip titles searched as well as pattern titles? Is a clip's kind a tag or a separate choice? The current tests use full, exact terms to avoid assuming these policies. (AT-4.2–AT-4.5)
5. Where does a clip-attached note appear on the PDF, and must users create/edit notes on iPad as well as desktop? (AT-5.3–AT-5.5)
6. When is a reading position saved, how long must cross-device updates take, and which page counts as current when two pages are visible? What happens on first open or when two devices are used simultaneously? Fill in the save interval before running resume tests. (AT-6.1–AT-6.4)

These questions are recorded for refinement; no answers from the product owner are implied. The files supplied contain requirements, not the owner's sewing-pattern test files or an app to execute against.

## Scope boundary

This suite covers backlog items 1–6. Source-navigation from clips/notes is item 8; broad iPad usability targets are item 9; offline reading is item 10. Those features are not added here. Basic iPad note display and cross-device resume remain covered because they are necessary to verify items 5 and 6 and the brief's two-device workflow. Tests are manual acceptance specifications, not automation tied to an unknown app implementation.
