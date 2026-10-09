# Pattern Clipper — Revised Acceptance Tests

## Test Setup

Use two accounts, **Sewist A** and **Sewist B**, to verify privacy. Each account has a name, email address, and password.

Use a desktop/laptop browser with a mouse for uploading PDFs and clipping. Use Safari on an iPad primarily for reading instructions, notes, and PDF markup.

Use at least two real sewing-pattern PDFs supplied by the product owner.

---

# 1. Accounts and Private Library

### AT-1.1 — Create an Account

**Given** I do not already have an account,\
**When** I enter my name, email address, and password and submit the registration form,\
**Then** my account is created and I can access my private pattern library.

### AT-1.2 — Sign In

**Given** I have an existing account,\
**When** I enter the correct email address and password,\
**Then** I am signed in and can access my pattern library.

### AT-1.3 — Reject Incorrect Password

**Given** I have an existing account,\
**When** I attempt to sign in with the correct email address but an incorrect password,\
**Then** I receive a sign-in error and cannot access the private library.

### AT-1.4 — Sign Out

**Given** I am signed in,\
**When** I sign out,\
**Then** I can no longer access my private library or PDFs without signing in again.

### AT-1.5 — Upload a Pattern

**Given** I am signed in on a laptop or desktop,\
**When** I upload a valid sewing-pattern PDF and enter its title and designer,\
**Then** the pattern appears in my library and can be opened.

### AT-1.6 — Keep Libraries Private

**Given** Sewist A and Sewist B have separate accounts and pattern libraries,\
**When** Sewist B signs in,\
**Then** Sewist B cannot see or access any PDFs, clips, notes, or annotations belonging to Sewist A.

---

# 2. View a Pattern

### AT-2.1 — View a PDF in the App

**Given** I have uploaded a pattern,\
**When** I open the pattern,\
**Then** its PDF pages display inside the application in the correct order.

### AT-2.2 — Read Instructions on iPad

**Given** a pattern has been uploaded,\
**When** I sign in on an iPad and open the pattern,\
**Then** I can read the pattern instructions in Safari without needing another PDF-reading application.

### AT-2.3 — Zoom and Scroll

**Given** a pattern is open,\
**When** I zoom in, zoom out, and scroll through the PDF,\
**Then** the PDF remains readable and the correct pages and content are displayed.

### AT-2.4 — Jump to a Page

**Given** a pattern PDF is open,\
**When** I enter a valid page number,\
**Then** the viewer navigates to that page.

### AT-2.5 — Reject Invalid Page Number

**Given** the PDF contains N pages,\
**When** I enter an invalid page such as 0, a number greater than N, or nonnumeric text,\
**Then** the application does not navigate to a nonexistent page and provides visible feedback.

---

# 3. Clip and Manage PDF Regions

The product owner's description of the clipper as being like a laptop's clipping/snipping tool fits the original drag-a-box requirement well. Your existing tests already use that basic behavior.

### AT-3.1 — Create a Clip

**Given** I am viewing a pattern PDF on a laptop or desktop,\
**When** I activate the clipping tool and drag a rectangular box around part of the page,\
**Then** the selected area is saved as a clip.

### AT-3.2 — Name a Clip

**Given** I have selected an area to clip,\
**When** I enter a title such as "Yardage" and save it,\
**Then** the clip is saved with that title.

### AT-3.3 — Save an Untitled Clip

**Given** I have selected an area of the PDF,\
**When** I save the clip without entering a title,\
**Then** the clip is still saved successfully.

### AT-3.4 — View Clips in a Separate Clips View

**Given** a pattern has saved clips,\
**When** I switch from the PDF view to the Clips view,\
**Then** the saved clips appear as thumbnails for quick reference.

### AT-3.5 — Use the Clips Whiteboard

**Given** several clips have been saved for a pattern,\
**When** I open its Clips view,\
**Then** I can freely move the clips around the whiteboard area.

### AT-3.6 — Reorder and Organize Clips

**Given** several clips are displayed on the whiteboard,\
**When** I move the clips into a different arrangement,\
**Then** the new arrangement is retained when I leave and return to the Clips view.

This treats **“organize”** as spatial organization on the whiteboard rather than inventing folders or categories that the product owner did not request.

### AT-3.7 — Rename a Clip

**Given** a saved clip exists,\
**When** I rename the clip and save the change,\
**Then** its new name is displayed and its clipped image remains unchanged.

### AT-3.8 — Delete a Clip

**Given** a saved clip exists,\
**When** I delete it,\
**Then** the clip is removed without deleting the original pattern PDF or its other clips.

### AT-3.9 — Switch Between PDF and Clips

**Given** I am viewing a pattern,\
**When** I select the Clips view,\
**Then** I leave the full PDF view and see the clip whiteboard.

**When** I switch back to the PDF view,\
**Then** I see the full PDF instead of the whiteboard.

This directly captures the PO's preference to **switch between the two rather than display them simultaneously**.

### AT-3.10 — Keep Clips with the Correct Pattern

**Given** Pattern A and Pattern B both have saved clips,\
**When** I open Pattern A's Clips view,\
**Then** only Pattern A's clips are displayed.

**When** I open Pattern B's Clips view,\
**Then** only Pattern B's clips are displayed.

---

# 4. Tags and Search

These requirements were not changed by the new answers, so most of your existing tests can remain.

### AT-4.1 — Tag a Pattern

**Given** I own a pattern,\
**When** I add a tag and reload the application,\
**Then** the tag remains associated with that pattern.

### AT-4.2 — Tag a Clip

**Given** I have a saved clip,\
**When** I add a tag to the clip and reload the application,\
**Then** the tag remains associated with that clip.

### AT-4.3 — Search by Pattern Title

**Given** my library contains multiple patterns,\
**When** I search using one pattern's title,\
**Then** matching patterns are displayed and unrelated patterns are excluded.

### AT-4.4 — Search by Designer

**Given** my library contains patterns from different designers,\
**When** I search using a designer's name,\
**Then** patterns matching that designer are displayed.

### AT-4.5 — Search by Tag

**Given** a pattern has a unique tag,\
**When** I search using that tag,\
**Then** the tagged pattern appears in the results.

### AT-4.6 — Filter Clips

**Given** clips from multiple patterns have been tagged "yardage",\
**When** I filter clips using the yardage tag,\
**Then** the matching clips are displayed and unrelated clips are excluded.

### AT-4.7 — Protect Search Privacy

**Given** Sewist B owns a pattern or clip containing a unique searchable value,\
**When** Sewist A searches for that value,\
**Then** Sewist B's pattern, clips, and other private information do not appear.

---

# 5. Notes and PDF Markup

This section needs the largest rewrite. The old tests explicitly required a note marker to remain pinned beside an instruction landmark. The PO has now said **typed notes belong in a sidebar**, while direct marks/drawings should appear on the PDF itself.

### AT-5.1 — Create a Typed Note

**Given** I am reading a pattern PDF,\
**When** I create a typed note for the current page and save it,\
**Then** the note appears in the notes sidebar associated with that page.

### AT-5.2 — View Notes in a Sidebar

**Given** the current page contains a saved typed note,\
**When** I open or view the notes sidebar,\
**Then** I can read the saved note without placing a typed-note marker over the PDF content.

### AT-5.3 — Access Notes on Laptop and iPad

**Given** I created a typed note while signed in on one device,\
**When** I open the same pattern using the same account on the other device,\
**Then** the saved note is available in the notes sidebar.

### AT-5.4 — Edit a Typed Note

**Given** a typed note exists,\
**When** I edit its text and save it,\
**Then** the updated text appears in the sidebar and the previous text is no longer displayed.

### AT-5.5 — Delete a Typed Note

**Given** a typed note exists,\
**When** I delete the note,\
**Then** it no longer appears in the notes sidebar while the PDF and other notes remain available.

### AT-5.6 — Draw or Mark Directly on the PDF on iPad

**Given** I am reading a pattern PDF on an iPad,\
**When** I use the markup tool to draw or make a mark directly on the displayed PDF page,\
**Then** the mark appears at the location where I drew it.

### AT-5.7 — Preserve PDF Markup

**Given** I have drawn a mark on a PDF page,\
**When** I leave the page or close the pattern and later reopen it,\
**Then** the saved mark is still visible in the same location on that page.

### AT-5.8 — Keep Notes and Markup Private

**Given** Sewist A has typed notes or PDF markup on a pattern,\
**When** Sewist B signs in,\
**Then** Sewist B cannot view Sewist A's notes, drawings, or marked-up PDF.

---

# 6. Pick Up Where I Left Off

The existing resume tests are already pretty solid and fit the laptop/iPad workflow, so these only need slight wording changes.

### AT-6.1 — Resume on the Same Device

**Given** I am reading Pattern A on page P,\
**When** I close the pattern and later reopen it,\
**Then** Pattern A opens on page P.

### AT-6.2 — Resume on Another Device

**Given** I stop reading Pattern A on page P on one device,\
**When** I later sign in on another device and open Pattern A,\
**Then** the pattern opens on page P.

### AT-6.3 — Update Position from iPad

**Given** Pattern A previously opened on page P,\
**When** I read through page Q on my iPad and later reopen the pattern,\
**Then** it opens on page Q rather than page P.

### AT-6.4 — Keep Positions Separate by Pattern

**Given** I stopped on page P in Pattern A and page R in Pattern B,\
**When** I reopen each pattern,\
**Then** Pattern A opens on page P and Pattern B opens on page R.

### AT-6.5 — Keep Reading Positions Separate by User

**Given** Sewist A and Sewist B each have their own copy of a pattern and stopped on different pages,\
**When** each user signs in and opens their copy,\
**Then** each pattern opens at that user's own saved location.
