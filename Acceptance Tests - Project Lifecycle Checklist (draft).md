# Pattern Clipper — Acceptance Tests: Project Lifecycle Checklist (DRAFT)

**Draft, not agreed.** These tests describe the team's proposed design in DECISIONS.md ("2026-12-03 — Project lifecycle checklist: questions before building"). They are written so building can start once the product owner answers follow-ups 45 to 55. Any test marked *(assumption)* is rewritten or removed if her answer differs. The backlog number is not settled; **12** is used below as a placeholder.

## Test Setup

Use the same setup as *Acceptance Tests - Backlog Items 7-10.md*: two accounts, **Sewist A** and **Sewist B**, each with a private library, and at least two real sewing-pattern PDFs supplied by the product owner. Perform acceptance checks against the **deployed app**, not just a local development server.

"Project" and "folder" mean the same thing: a project on the Projects page, which can hold PDFs and other projects. A "step" is one line on a project's checklist.

---

# 12. Project Lifecycle Checklist

*As a sewist, I want a checklist of steps on each project, so that I can see how far along I am and what to do next.*

### AT-12.1 — A New Project Starts With Steps *(assumption: follow-up 46)*

**Given** I am on the Projects page,\
**When** I create a new project,\
**Then** its page shows a checklist of the starter steps, none of them ticked, and the project shows "0 of 9 steps done".

### AT-12.2 — Tick a Step

**Given** a project with an unticked step "Cut the fabric",\
**When** I tick it,\
**Then** the step shows as done (ticked and struck through, not only a colour change), and the project's progress goes up by one.

### AT-12.3 — Untick a Step Ticked by Mistake

**Given** a project with a ticked step "Sew",\
**When** I untick it,\
**Then** the step shows as not done, and the project's progress goes down by one.

### AT-12.4 — Add My Own Step *(assumption: follow-up 48)*

**Given** a project with a checklist,\
**When** I add a step "Add buttons",\
**Then** it appears at the end of the list, unticked, and the total number of steps goes up by one.

### AT-12.5 — A Step Needs Words *(assumption: follow-up 48)*

**Given** I am adding a step,\
**When** I save it with no text,\
**Then** the step is not added, and a message beside the step's text box tells me it needs a name.

### AT-12.6 — Rename, Reorder and Remove Steps *(assumption: follow-up 48)*

**Given** a project with steps "Cut the fabric" then "Wash and dry the fabric",\
**When** I move "Wash and dry the fabric" up, rename "Sew" to "Sew bodice", and remove "Make a test version",\
**Then** the checklist shows the new order and name, "Make a test version" is gone, and progress counts only the remaining steps.

### AT-12.7 — Changes Stay in One Project *(assumption: follow-up 47)*

**Given** I have changed the steps in Project One,\
**When** I create Project Two,\
**Then** Project Two starts with the starter steps, and Project One's steps are unchanged.

### AT-12.8 — See Progress on the Projects Page *(assumption: follow-up 51)*

**Given** Project One has 3 of its 9 steps ticked,\
**When** I open the Projects page,\
**Then** Project One's tile says "3 of 9 steps done" in words.

### AT-12.9 — Keep My Progress

**Given** I have ticked steps in a project,\
**When** I leave the app and open the project later, on the same device or the other one,\
**Then** the same steps are ticked, in the same order, with the same names.

### AT-12.10 — Folders Inside a Project Have Their Own Checklist *(assumption: follow-up 49)*

**Given** Project One holds a folder, Project Two,\
**When** I tick steps in Project Two,\
**Then** Project Two's progress changes and Project One's does not.

### AT-12.11 — The Checklist Comes Back With a Restored Project

**Given** I ticked 4 steps in a project and then deleted it,\
**When** I restore it from Recently Deleted within 30 days,\
**Then** its checklist is back with the same 4 steps ticked.

### AT-12.12 — Read the Checklist Offline *(assumption: follow-up 55)*

**Given** I made a project available offline and I am now offline on my iPad,\
**When** I open the project,\
**Then** I can read its checklist and see which steps are done, and the app tells me ticking steps needs a connection.

### AT-12.13 — Use It Without a Mouse

**Given** a project with a checklist,\
**When** I use only the keyboard, or only touch on my iPad,\
**Then** I can reach every step, tick and untick it, add, rename, move and remove steps.

### AT-12.14 — Keep This Private

**Given** Sewist A has a project with a checklist,\
**When** Sewist B signs in and tries to view, tick, change or remove Sewist A's steps, including through a saved direct link,\
**Then** Sewist B is refused as if the project did not exist, and Sewist A's checklist is unchanged.

---

## Product-Owner Clarifications Before Implementation

The questions are follow-ups 45 to 55 in DECISIONS.md. Tests that depend on one say so above. If she asks for any of the following, new tests are needed and are not drafted here: a project status (planned, in progress, finished) or a Finished section (52), dates on steps (53), notes on steps (54), steps that open a page of a PDF (50), ticking while offline (55), or an account-wide starting list she can edit (47).
