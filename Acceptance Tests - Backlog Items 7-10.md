# Pattern Clipper — Acceptance Tests: Backlog Items 7–10

## Test Setup

Use two accounts, **Sewist A** and **Sewist B**, to verify privacy. Each account has a private pattern library.

Use a desktop/laptop browser with a mouse for clipping and project setup. Use **Safari on a real iPad** for reading, navigation, notes, and connection-loss tests.

Use at least two real sewing-pattern PDFs supplied by the product owner, including a multipage pattern with instructions and notes on different pages. Perform acceptance checks against the **deployed app**, not just a local development server.

For offline tests, open the pattern while online, then disable every internet connection available to the iPad (including cellular data, if applicable). Confirm it has no network connection before continuing.

Tests below use the same **Given / When / Then** wording and `AT-[story].[test]` numbering as *Acceptance Tests - Backlog Items 1-6.md*. A test explicitly marked **pending product-owner confirmation** is a proposed acceptance criterion, not a confirmed implementation requirement.

---

# 7. Projects

### AT-7.1 — Create a Project from a Pattern

**Given** I am signed in and have a saved pattern in my library,\
**When** I create a project for that pattern and enter a project name, size, and fabric description,\
**Then** the project is saved under the correct pattern with the name, size, and fabric description I entered.

### AT-7.2 — Record Multiple Makes of the Same Pattern

**Given** I already have a project for Pattern A,\
**When** I create a second project for Pattern A with a different name, size, or fabric description,\
**Then** both projects remain available as separate records associated with Pattern A.

### AT-7.3 — Preserve Project Details

**Given** I have saved a project with a name, size, and fabric description,\
**When** I leave the pattern and later return to its projects,\
**Then** I can find that project and read the same saved details.

### AT-7.4 — Create a Pattern-Level Note

**Given** Pattern A has one or more projects,\
**When** I save a typed note for Pattern A without assigning it to an individual project,\
**Then** the note remains associated with Pattern A and is not treated as a note belonging only to one project.

### AT-7.5 — Create a Project-Level Note

**Given** Pattern A has a project named Project One,\
**When** I save a typed note for Project One on a page of Pattern A,\
**Then** the note is associated with Project One and that PDF page rather than being saved as a pattern-level note.

### AT-7.6 — Keep Notes Separate Across Projects

**Given** Pattern A has Project One and Project Two, and I have saved a note specifically for Project One,\
**When** I view the notes belonging to Project Two,\
**Then** the Project One note is not shown as a Project Two note and remains available in Project One.

### AT-7.7 — Preserve Note Scope After Reopening

**Given** Pattern A has both a pattern-level note and a note belonging to Project One,\
**When** I leave the application and later reopen Pattern A and Project One,\
**Then** both notes remain available with their original pattern-level or project-level associations.

### AT-7.8 — Keep Projects and Project Notes Private

**Given** Sewist A has projects and project-specific notes for a private pattern,\
**When** Sewist B signs in and tries to view Sewist A's projects or project notes, including through a saved direct link,\
**Then** Sewist B cannot view those projects, their details, or their notes.

---

# 8. Back to the Source

### AT-8.1 — Open a Clip's Original PDF Location

**Given** I have a saved clip taken from a known position on page P of Pattern A,\
**When** I use the clip's action to return to its source,\
**Then** the full PDF for Pattern A opens at page P with the clipped region brought into view.

### AT-8.2 — Return from a Clip in Whole-Library Results

**Given** I have found a saved clip from Pattern A using the whole-library clips search,\
**When** I use that clip's action to return to its source,\
**Then** Pattern A's full PDF opens at the saved page and clipped position, rather than opening an unrelated pattern or only the Clips view.

### AT-8.3 — Open a Note's Original PDF Page

**Given** I have a saved typed note associated with page P of Pattern A,\
**When** I use the note's action to return to its source,\
**Then** the full PDF for Pattern A opens at page P and I can view the note in the notes sidebar.

### AT-8.4 — Return to a Note's Exact Position (Pending Product-Owner Confirmation)

**Given** I have a saved note with an identified source position on page P of Pattern A,\
**When** I use the note's action to return to its source,\
**Then** the PDF opens at page P with that source position brought into view.

### AT-8.5 — Preserve the Correct Source for Different Clips

**Given** I have clips from different pages or different patterns,\
**When** I return to the source of each clip in turn,\
**Then** each action opens its own original pattern, page, and clipped position without using the location of the previously opened clip.

---

# 9. Smooth Reading on the iPad

### AT-9.1 — Scroll Through a Real Pattern in Safari

**Given** I have opened a real multipage sewing-pattern PDF in Safari on an iPad,\
**When** I scroll through its instruction pages using touch,\
**Then** the pages continue rendering in the correct order and the app remains responsive rather than freezing or losing my place.

### AT-9.2 — Zoom Without Interrupting Reading

**Given** I am reading a pattern PDF in Safari on an iPad,\
**When** I zoom in and out using the app's available zoom controls,\
**Then** the PDF remains legible and usable without requiring me to close or reload the reader.

### AT-9.3 — Show Notes for the Current Page While Scrolling

**Given** I have saved different typed notes on pages P and Q and have the notes sidebar open on page P,\
**When** I scroll to page Q in Safari on the iPad,\
**Then** the sidebar displays the notes for page Q without incorrectly presenting page P's notes as notes for page Q.

### AT-9.4 — Keep Notes Usable While Zoomed In

**Given** I have opened a PDF page with saved notes in Safari on an iPad,\
**When** I zoom the PDF and open or use the notes sidebar,\
**Then** I can still read the PDF and the notes, and the note content stays associated with the correct page.

### AT-9.5 — Operate Reading Controls by Touch

**Given** I am using Safari on an iPad without a mouse or keyboard,\
**When** I use the PDF reader's page navigation, zoom, and notes controls with my fingers,\
**Then** I can reliably activate the intended controls without requiring precise mouse-style pointing.

### AT-9.6 — Continue Reading When Switching Between PDF and Notes

**Given** I am reading a pattern and its saved notes on an iPad,\
**When** I repeatedly open and close the notes sidebar while scrolling and zooming,\
**Then** the PDF and notes remain usable and the reader does not freeze or display notes for the wrong page.

---

# 10. Works with a Weak Connection

### AT-10.1 — Keep the Open PDF Readable After Wi-Fi Drops

**Given** I have opened Pattern A's PDF in Safari on my iPad while connected to the internet,\
**When** the iPad loses its internet connection while the PDF reader remains open,\
**Then** I can still read the PDF page that was open without a network connection.

### AT-10.2 — Navigate the Open Pattern Without a Connection

**Given** I have opened Pattern A while online and the PDF reader is still open,\
**When** I disconnect the iPad from the internet and scroll or navigate to other pages of that PDF,\
**Then** those pages remain readable without restoring the internet connection.

### AT-10.3 — Read Previously Saved Notes Offline

**Given** I have opened Pattern A online and it has saved typed notes on more than one PDF page,\
**When** the iPad loses its internet connection and I navigate between those pages,\
**Then** I can read the saved notes associated with those pages without a connection.

### AT-10.4 — Reopen a Previously Opened Pattern Fully Offline

**Given** I previously opened Pattern A and its saved notes on my iPad while online and then closed the app or browser tab,\
**When** I reopen the application and Pattern A in Safari while the iPad is completely offline,\
**Then** I can read the previously opened PDF and its saved notes without reconnecting to the internet.

### AT-10.5 — Prevent Access to Another User's Offline Data

**Given** Sewist A has opened a private pattern and its notes on an iPad and then successfully signed out while online,\
**When** the iPad is disconnected from the internet and someone attempts to access that previously opened private content without Sewist A's signed-in session,\
**Then** Sewist A's PDF and notes are not exposed through the app.

### AT-10.6 — Continue Reading After Connectivity Returns

**Given** I have kept Pattern A and its saved notes open and readable during a loss of internet connectivity,\
**When** the iPad reconnects to the internet,\
**Then** the PDF and its saved notes remain readable without losing their existing content and the offline indicator clears.

### AT-10.7 — Show When the Application Is Offline

**Given** I have opened a saved pattern in Safari on my iPad while connected to the internet,\
**When** the iPad loses its internet connection,\
**Then** the application visibly indicates that I am offline and explains that previously saved patterns and notes remain available to read.

---

## Product-Owner Clarifications Before Implementation

These questions **do not alter the current acceptance-test format**. They identify decisions that cannot be safely inferred from the brief.

1. **Story 8 — Exact location of typed notes:** The brief says a note should return to its PDF *page and position*, but the existing Story 5 implementation and revised acceptance tests associate sidebar notes with a *page only*, not an exact point. Should Story 8 add a position to typed notes (AT-8.4), or is returning to the correct page and displaying the note in the sidebar (AT-8.3) sufficient?
2. **Story 9 — Meaning of “smoothly” and “large enough”:** What devices, representative PDF sizes, and concrete pass/fail expectations should the team use? The tests currently specify observable functionality rather than inventing a numeric speed or minimum target-size requirement.
3. **Story 10 — Team implementation target:** For this story, the team will implement offline reopening of previously opened PDFs and saved notes after Safari has closed (AT-10.4), in addition to continued reading when a connection drops (AT-10.1–AT-10.3) and an offline status indicator (AT-10.7). Offline creation, editing, and synchronization are not included in these acceptance criteria. This is the team's chosen stronger interpretation of the existing offline-reading requirement, not a separately confirmed product-owner instruction.

The remainder of these tests are drafted from the Team Brief and the acceptance-test patterns used for Stories 1–6. A passed acceptance test still requires verification against the deployed application on the intended device.
