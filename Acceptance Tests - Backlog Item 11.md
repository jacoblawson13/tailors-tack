# Pattern Clipper — Acceptance Tests: Backlog Item 11

## Test Setup

Use the same setup as *Acceptance Tests - Backlog Items 7-10.md*: two accounts, **Sewist A** and **Sewist B**, each with a private library, and at least two real sewing-pattern PDFs supplied by the product owner. Perform acceptance checks against the **deployed app**, not just a local development server.

Tests below use the same **Given / When / Then** wording and `AT-[story].[test]` numbering as the earlier acceptance tests. "Project" and "folder" mean the same thing: a project on the Projects page, which can hold PDFs and other projects. "My library" is the main PDF library.

---

# 11. PDF Retention After Project Deletion

*As a sewist, when I delete a project, I want its PDFs to return to my main PDF library rather than being deleted, so that I never lose a pattern by tidying up my projects.*

### AT-11.1 — Keep a Project's PDFs When It Is Deleted

**Given** I have a project that holds PDF A, and PDF A is in no other project,\
**When** I delete the project,\
**Then** the project moves to Recently Deleted, PDF A is still listed in My library and opens normally, and PDF A is not in Recently Deleted.

### AT-11.2 — Say What Happens to the PDFs Before and After Deleting

**Given** I have a project that holds PDF A and PDF B,\
**When** I choose to delete the project,\
**Then** the confirmation tells me the PDFs in it will not be deleted and will stay in my library, and after I confirm, the message names PDF A and PDF B as still in my library.

### AT-11.3 — Keep PDFs That Are Also in Other Projects

**Given** PDF A is in Project One and Project Two,\
**When** I delete Project One,\
**Then** PDF A is still in My library and still in Project Two, with the size and materials I recorded for it in Project Two.

### AT-11.4 — Keep PDFs in Folders Inside the Deleted Project

**Given** Project One holds a folder, Project Two, and PDF A is only in Project Two,\
**When** I delete Project One,\
**Then** Project One and Project Two both move to Recently Deleted, and PDF A is still in My library.

### AT-11.5 — Keep a PDF's Own Work

**Given** PDF A, in a project I am about to delete, has clips, notes, drawings and a saved reading position,\
**When** I delete the project and open PDF A from My library,\
**Then** its clips, notes (each still labelled with the project it was written in), drawings and reading position are all still there.

### AT-11.6 — Restore a Project With Its PDFs

**Given** I deleted a project that held PDF A, and its 30 days in Recently Deleted are not up,\
**When** I restore the project,\
**Then** the project is back on the Projects page and PDF A is in it again, with the size and materials I recorded for it there, without my having to restore PDF A separately.

### AT-11.7 — Keep PDFs After a Deleted Project Is Gone for Good

**Given** I deleted a project that held PDF A, and 30 days have passed,\
**When** the project is removed from Recently Deleted,\
**Then** PDF A is still in My library with its clips, notes and drawings.

### AT-11.8 — Keep This Private

**Given** Sewist A has a project that holds PDF A,\
**When** Sewist B signs in and tries to delete or restore Sewist A's project, including through a saved direct link,\
**Then** Sewist B is refused as if the project did not exist, and Sewist A's project and PDF A are unchanged.

### AT-11.9 — Bring Back PDFs an Earlier Project Delete Removed

**Given** before this item was released, I deleted a project and PDF A, which was only in it, went to Recently Deleted with it less than 30 days ago,\
**When** the release with this item is deployed,\
**Then** PDF A is back in My library, unless another PDF in my library now has the same title, in which case it stays in Recently Deleted for me to restore under a new title.

---

## Product-Owner Clarifications Before Implementation

These questions **do not alter the acceptance-test format**. They identify decisions that cannot be safely inferred from the request.

1. **PDFs already sent to Recently Deleted by deleting a project.** Before this item, deleting a project sent the PDFs that were only in it to Recently Deleted (see DECISIONS.md, "Projects as folders"). The team chose (Franklin, 2026-11-11) to bring those back to My library automatically, as long as their 30 days are not up and their title is not now used by another PDF. Is that what she wants?
2. **Materials for a deleted project.** The size and materials recorded for a PDF in a project belong to that project, so they go when the project is removed for good after 30 days, while the PDF stays. Is that what she expects?
