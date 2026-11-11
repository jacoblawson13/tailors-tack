import { act, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http } from "msw";

import {
  error,
  fake,
  seedNote as seedStoredNote,
  seedPatterns,
  seedProject,
  seedUser,
} from "../test/handlers";
import type { Note } from "../api/client";
import { scrollMiddleTo } from "../test/intersectionObserver";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;
const NOTES_URL = "*/api/v1/patterns/:id/notes";

let selectedProjectId = 0;
function seedOwnPattern(): void {
  const owner = seedUser();
  seedPatterns(1, owner.id);
  selectedProjectId = seedProject(PATTERN, { name: "Linen dress" }).id;
}

function seedNote(patternId: number, changes: Partial<Note> = {}): Note {
  return seedStoredNote(patternId, {
    project_id: selectedProjectId,
    origin_project_name: "Linen dress",
    ...changes,
  });
}

/** Open the pattern and turn on Edit notes. Returns the selected-project notes column. */
async function openNotes(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN)}`);
  await user.click(await screen.findByRole("button", { name: "Edit notes" }));
  return sidebar();
}

async function scrollToPage(pageNumber: number) {
  scrollMiddleTo(await screen.findByRole("figure", { name: `Page ${String(pageNumber)} of 3` }));
}

const sidebar = () => screen.getByRole("complementary", { name: /^Linen dress notes/ });

describe("The notes beside the PDF", () => {
  it("shows the page's notes read-only at first, and Edit notes adds the buttons", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Always on show" });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    const notes = await screen.findByRole("complementary", { name: "Linen dress notes, page 1" });
    expect(await within(notes).findByText("Always on show")).toBeVisible();
    expect(within(notes).getByRole("button", { name: "Show in PDF, page 1" })).toBeVisible();
    expect(within(notes).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(
      within(notes).queryByRole("button", { name: "Add a note for Linen dress" }),
    ).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Edit notes" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(within(notes).getByRole("button", { name: "Edit" })).toBeVisible();
    expect(within(notes).getByRole("button", { name: "Add a note for Linen dress" })).toBeVisible();

    await user.click(toggle);
    expect(within(notes).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(within(notes).getByText("Always on show")).toBeVisible();
    expect(screen.getAllByRole("figure")).toHaveLength(3);
  });

  it("drops a half-written note when Edit notes is turned off", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.type(within(notes).getByLabelText("New note for Linen dress, page 1"), "Half done");
    await user.click(screen.getByRole("button", { name: "Edit notes" }));
    await user.click(screen.getByRole("button", { name: "Edit notes" }));

    expect(
      within(notes).queryByLabelText("New note for Linen dress, page 1"),
    ).not.toBeInTheDocument();
    expect(within(notes).getByRole("button", { name: "Add a note for Linen dress" })).toBeVisible();
    expect(fake.notes).toEqual([]);
  });

  it("says it is loading until the notes arrive", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Arrived" });
    server.use(
      http.get(NOTES_URL, async () => {
        await delay(300);
        return undefined; // Fall through to the normal handler.
      }),
    );
    // Notes load as soon as the PDF opens, with nothing to turn on.
    renderRoute(`/patterns/${String(PATTERN)}`);
    const notes = await screen.findByRole("complementary", { name: "Linen dress notes, page 1" });

    expect(within(notes).getByText("Loading notes…")).toBeVisible();
    expect(await within(notes).findByText("Arrived")).toBeVisible();
  });

  it("says when the page has no notes", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 2, body: "Only on page 2" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    expect(await within(notes).findByText("No Linen dress notes on this page.")).toBeVisible();
    expect(within(notes).queryByText("Only on page 2")).not.toBeInTheDocument();
  });

  it("explains a failed load, and Try again loads the notes", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Back again" });
    server.use(
      http.get(NOTES_URL, () => error(500, "server_error", "The server had a problem."), {
        once: true,
      }),
    );
    const user = userEvent.setup();
    const notes = await openNotes(user);

    const alert = await within(notes).findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn’t load the notes for page 1. The server had a problem.",
    );
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await within(notes).findByText("Back again")).toBeVisible();
    expect(within(notes).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lists the page's notes oldest first, with her line breaks kept", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "First note", created_at: "2026-10-01T10:00:00Z" });
    seedNote(PATTERN, { body: "Step 4:\nclip the curve", created_at: "2026-10-01T11:00:00Z" });
    seedNote(PATTERN, { page_number: 3, body: "Page 3 note" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    const items = await within(notes).findAllByRole("listitem");
    expect(items.map((item) => item.querySelectorAll("p")[1]?.textContent)).toEqual([
      "First note",
      "Step 4:\nclip the curve",
    ]);
    expect(within(notes).queryByText("Page 3 note")).not.toBeInTheDocument();
  });

  it("says when a page has more notes than it shows", async () => {
    seedOwnPattern();
    for (let i = 0; i < 101; i++) seedNote(PATTERN, { body: `Note ${String(i)}` });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    expect(
      await within(notes).findByText("Showing the first 100 of 101 notes on this page."),
    ).toBeVisible();
    expect(within(notes).getAllByRole("listitem")).toHaveLength(100);
  });
});

describe("Following the page she is reading", () => {
  it("shows the notes for the page in the middle of the screen", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 1, body: "Page 1 note" });
    seedNote(PATTERN, { page_number: 2, body: "Page 2 note" });
    const user = userEvent.setup();
    const notes = await openNotes(user);
    expect(await within(notes).findByText("Page 1 note")).toBeVisible();

    await scrollToPage(2);

    expect(screen.getByRole("complementary", { name: "Linen dress notes, page 2" })).toBeVisible();
    expect(await within(sidebar()).findByText("Page 2 note")).toBeVisible();
    expect(within(sidebar()).queryByText("Page 1 note")).not.toBeInTheDocument();
  });

  it("shows the notes for a page she jumps to", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 3, body: "Page 3 note" });
    const user = userEvent.setup();
    await openNotes(user);

    await user.click(screen.getByRole("button", { name: "More" }));
    await user.type(screen.getByRole("textbox", { name: "Go to page" }), "3{Enter}");

    expect(
      await screen.findByRole("complementary", { name: "Linen dress notes, page 3" }),
    ).toBeVisible();
    expect(await within(sidebar()).findByText("Page 3 note")).toBeVisible();
  });

  it("shows the notes for the page the pattern reopens on", async () => {
    seedOwnPattern();
    const pattern = fake.patterns.find((p) => p.id === PATTERN);
    if (!pattern) throw new Error("The pattern was not seeded.");
    pattern.last_viewed_page = 3;
    seedNote(PATTERN, { page_number: 1, body: "Page 1 note" });
    seedNote(PATTERN, { page_number: 3, body: "Page 3 note" });
    const user = userEvent.setup();

    const notes = await openNotes(user);

    expect(
      await screen.findByRole("complementary", { name: "Linen dress notes, page 3" }),
    ).toBeVisible();
    expect(await within(notes).findByText("Page 3 note")).toBeVisible();
    expect(within(notes).queryByText("Page 1 note")).not.toBeInTheDocument();
  });
});

describe("Cross-device notes (AT-5.3)", () => {
  it("shows a note created on one device when the same account opens the pattern on another", async () => {
    seedOwnPattern();
    const user = userEvent.setup();

    const firstDevice = renderRoute(`/patterns/${String(PATTERN)}`);

    await user.click(await screen.findByRole("button", { name: "Edit notes" }));
    const firstNotes = sidebar();

    await user.click(
      within(firstNotes).getByRole("button", { name: "Add a note for Linen dress" }),
    );
    await user.type(
      within(firstNotes).getByLabelText("New note for Linen dress, page 1"),
      "Made on the laptop",
    );
    await user.click(within(firstNotes).getByRole("button", { name: "Save note" }));

    expect(await within(firstNotes).findByText("Made on the laptop")).toBeVisible();

    firstDevice.unmount();
    window.localStorage.clear();

    renderRoute(`/patterns/${String(PATTERN)}`);

    // Read-only on the second device: nothing to turn on to see it.
    expect(await screen.findByRole("button", { name: "Edit notes", pressed: false })).toBeVisible();
    expect(await within(sidebar()).findByText("Made on the laptop")).toBeVisible();
  });
});

describe("Adding a note (AT-5.1)", () => {
  it("saves a note for the current page and shows it in the sidebar", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);
    await scrollToPage(2);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    const box = within(notes).getByLabelText("New note for Linen dress, page 2");
    expect(box).toHaveFocus();
    await user.type(box, "  Used a 1 cm seam allowance  ");
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(await within(notes).findByText("Note saved.")).toHaveFocus();
    expect(within(notes).getByText("Used a 1 cm seam allowance")).toBeVisible();
    expect(
      within(notes).queryByLabelText("New note for Linen dress, page 2"),
    ).not.toBeInTheDocument();
    expect(fake.notes.map(({ page_number, body }) => ({ page_number, body }))).toEqual([
      { page_number: 2, body: "Used a 1 cm seam allowance" },
    ]);
  });

  it("keeps the note on the page she started it on, even if she scrolls on", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 2, body: "Page 2 note" });
    const user = userEvent.setup();
    const notes = await openNotes(user);
    await within(notes).findByText("No Linen dress notes on this page.");

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.type(within(notes).getByLabelText("New note for Linen dress, page 1"), "Fold line");
    await scrollToPage(2);

    expect(screen.getByRole("complementary", { name: "Linen dress notes, page 1" })).toBeVisible();
    expect(
      within(notes).getByText(
        "You’re reading page 2. Finish with this note to see that page’s notes.",
      ),
    ).toBeVisible();

    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(
      await screen.findByRole("complementary", { name: "Linen dress notes, page 2" }),
    ).toBeVisible();
    expect(await within(sidebar()).findByText("Page 2 note")).toBeVisible();
    expect(fake.notes.at(-1)).toMatchObject({ page_number: 1, body: "Fold line" });
  });

  it("refuses an empty note, with the message tied to the box", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.type(within(notes).getByLabelText("New note for Linen dress, page 1"), "   ");
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    const box = within(notes).getByLabelText("New note for Linen dress, page 1");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveAccessibleDescription(
      expect.stringContaining("Write something before saving the note."),
    );
    expect(box).toHaveFocus();
    expect(fake.notes).toEqual([]);
  });

  it("refuses a note over 2,000 characters, with the message tied to the box", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.paste("x".repeat(2001));
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(
      within(notes).getByLabelText("New note for Linen dress, page 1"),
    ).toHaveAccessibleDescription(
      expect.stringContaining("Notes can be at most 2,000 characters. This one has 2,001."),
    );
    expect(fake.notes).toEqual([]);
  });

  it("keeps what she wrote when the save fails", async () => {
    seedOwnPattern();
    server.use(http.post(NOTES_URL, () => error(500, "server_error", "The server had a problem.")));
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.type(
      within(notes).getByLabelText("New note for Linen dress, page 1"),
      "Don't lose me",
    );
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(await within(notes).findByRole("alert")).toHaveTextContent(
      "The note wasn’t saved. The server had a problem.",
    );
    expect(within(notes).getByLabelText("New note for Linen dress, page 1")).toHaveValue(
      "Don't lose me",
    );
  });

  it("throws the draft away on Escape and returns focus to Add a note", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note for Linen dress" }));
    await user.type(within(notes).getByLabelText("New note for Linen dress, page 1"), "Never mind");
    await user.keyboard("{Escape}");

    expect(
      within(notes).queryByLabelText("New note for Linen dress, page 1"),
    ).not.toBeInTheDocument();
    expect(within(notes).getByRole("button", { name: "Add a note for Linen dress" })).toHaveFocus();
    expect(fake.notes).toEqual([]);
  });
});

describe("Editing a note (AT-5.4)", () => {
  it("replaces the text, and the old text is gone", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "First try" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    const edit = await within(notes).findByRole("button", { name: "Edit" });
    expect(edit).toHaveAccessibleDescription("First try");
    await user.click(edit);
    const box = within(notes).getByLabelText("Edit note on page 1");
    expect(box).toHaveValue("First try");
    expect(box).toHaveFocus();
    await user.clear(box);
    await user.type(box, "Second try worked");
    await user.click(within(notes).getByRole("button", { name: "Save changes" }));

    expect(await within(notes).findByText("Note updated.")).toHaveFocus();
    expect(within(notes).getByText("Second try worked")).toBeVisible();
    expect(within(notes).queryByText("First try")).not.toBeInTheDocument();
    expect(fake.notes[0]?.body).toBe("Second try worked");
  });

  it("refuses to save the note empty", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Keep me" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(await within(notes).findByRole("button", { name: "Edit" }));
    await user.clear(within(notes).getByLabelText("Edit note on page 1"));
    await user.click(within(notes).getByRole("button", { name: "Save changes" }));

    expect(within(notes).getByLabelText("Edit note on page 1")).toHaveAccessibleDescription(
      expect.stringContaining("Write something before saving the note."),
    );
    expect(fake.notes[0]?.body).toBe("Keep me");
  });

  it("leaves the note as it was on Cancel, with focus back on its Edit button", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Unchanged" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(await within(notes).findByRole("button", { name: "Edit" }));
    await user.type(within(notes).getByLabelText("Edit note on page 1"), " but not saved");
    await user.click(within(notes).getByRole("button", { name: "Cancel" }));

    expect(within(notes).getByText("Unchanged")).toBeVisible();
    expect(within(notes).getByRole("button", { name: "Edit" })).toHaveFocus();
    expect(fake.notes[0]?.body).toBe("Unchanged");
  });

  it("explains a failed save and keeps the edit open", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Original" });
    server.use(
      http.patch(`${NOTES_URL}/:noteId`, () =>
        error(404, "note_not_found", "Note 3 does not exist."),
      ),
    );
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(await within(notes).findByRole("button", { name: "Edit" }));
    await user.type(within(notes).getByLabelText("Edit note on page 1"), " edited");
    await user.click(within(notes).getByRole("button", { name: "Save changes" }));

    expect(await within(notes).findByRole("alert")).toHaveTextContent(
      "The note wasn’t changed. Note 3 does not exist.",
    );
    expect(within(notes).getByLabelText("Edit note on page 1")).toHaveValue("Original edited");
  });
});

describe("Deleting a note (AT-5.5)", () => {
  it("asks first, then removes only that note and leaves the PDF", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Gone soon" });
    seedNote(PATTERN, { body: "Staying" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(
      await within(notes).findByRole("button", { name: "Delete", description: "Gone soon" }),
    );
    const confirm = within(notes).getByRole("group", {
      name: "Delete this note? You can’t get it back.",
    });
    expect(within(confirm).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(confirm).getByRole("button", { name: "Delete note" }));

    expect(await within(notes).findByText("Note deleted.")).toHaveFocus();
    expect(within(notes).queryByText("Gone soon")).not.toBeInTheDocument();
    expect(within(notes).getByText("Staying")).toBeVisible();
    expect(screen.getAllByRole("figure")).toHaveLength(3);
    expect(fake.notes.map((n) => n.isDeleted)).toEqual([true, false]);
  });

  it("keeps the note when she presses Escape, with focus back on its Edit button", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Still here" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(await within(notes).findByRole("button", { name: "Delete" }));
    await user.keyboard("{Escape}");

    expect(within(notes).queryByRole("group")).not.toBeInTheDocument();
    expect(within(notes).getByText("Still here")).toBeVisible();
    expect(within(notes).getByRole("button", { name: "Edit" })).toHaveFocus();
    expect(fake.notes[0]?.isDeleted).toBe(false);
  });

  it("explains a failed delete and keeps the note", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Can't go" });
    server.use(
      http.delete(`${NOTES_URL}/:noteId`, () =>
        error(500, "server_error", "The server had a problem."),
      ),
    );
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(await within(notes).findByRole("button", { name: "Delete" }));
    await user.click(within(notes).getByRole("button", { name: "Delete note" }));

    expect(await within(notes).findByRole("alert")).toHaveTextContent(
      "The note wasn’t deleted. The server had a problem.",
    );
    expect(within(notes).getByText("Can't go")).toBeVisible();
  });
});

describe("Desktop PDF focus mode", () => {
  it("widens the PDF without unmounting notes, and remembers the choice", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Keep this note" });
    const user = userEvent.setup();
    const first = renderRoute(`/patterns/${String(PATTERN)}`);
    const notes = await screen.findByRole("complementary", { name: "Linen dress notes, page 1" });
    expect(await within(notes).findByText("Keep this note")).toBeVisible();

    const focus = screen.getByRole("button", { name: "Focus PDF" });
    expect(focus).toHaveAttribute("aria-pressed", "false");
    await user.click(focus);
    expect(screen.getByRole("button", { name: "Show side notes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(notes).toHaveClass("lg:hidden");
    expect(screen.getByRole("region", { name: "PDF pages" })).toBeInTheDocument();
    expect(window.localStorage.getItem("pattern-clipper:pattern:2:sideNotesHidden")).toBe("true");

    first.unmount();
    renderRoute(`/patterns/${String(PATTERN)}`);
    const restore = await screen.findByRole("button", { name: "Show side notes" });
    await user.click(restore);
    expect(screen.getByRole("button", { name: "Focus PDF" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(window.localStorage.getItem("pattern-clipper:pattern:2:sideNotesHidden")).toBe("false");
  });

  it("reveals the notes when editing begins and does not allow hiding an active editor", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);
    await user.click(await screen.findByRole("button", { name: "Focus PDF" }));
    await user.click(screen.getByRole("button", { name: "Edit notes" }));
    const focus = screen.getByRole("button", { name: "Focus PDF" });
    expect(focus).toBeDisabled();
    expect(focus).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("complementary", { name: "Linen dress notes, page 1" }),
    ).not.toHaveClass("lg:hidden");
    expect(window.localStorage.getItem("pattern-clipper:pattern:2:sideNotesHidden")).toBe("false");
  });
});

describe("Narrow screens: one list at a time in a sheet", () => {
  it("switches between the project and pattern lists, and folds the sheet away", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Linen one" });
    seedNote(PATTERN, { body: "Linen two" });
    seedStoredNote(PATTERN, { body: "Legacy note", project_id: null, origin_project_name: null });
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    const choice = await screen.findByRole("group", { name: "Notes to show" });
    // The selected project's list is open initially; other-origin notes stay available.
    const projectTab = await within(choice).findByRole("button", {
      name: "Linen dress, 2 on this page",
    });
    const patternTab = within(choice).getByRole("button", {
      name: "Other PDF notes, 1 on this page",
    });
    expect(projectTab).toHaveAttribute("aria-pressed", "true");
    expect(patternTab).toHaveAttribute("aria-pressed", "false");
    await user.click(patternTab);
    expect(patternTab).toHaveAttribute("aria-pressed", "true");
    expect(projectTab).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("complementary", { name: "Other PDF notes, page 1" })).toContainElement(
      screen.getByText("Legacy note"),
    );

    const hide = screen.getByRole("button", { name: "Hide notes" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    await user.click(hide);
    const show = screen.getByRole("button", { name: "Show notes" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(patternTab).toHaveAttribute("aria-pressed", "false");

    // Choosing a list unfolds the sheet again.
    await user.click(patternTab);
    expect(screen.getByRole("button", { name: "Hide notes" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(patternTab).toHaveAttribute("aria-pressed", "true");
  });

  it("unfolds the sheet when Edit notes is turned on", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);
    await user.click(await screen.findByRole("button", { name: "Hide notes" }));

    await user.click(screen.getByRole("button", { name: "Edit notes" }));

    expect(screen.queryByRole("button", { name: /^(Show|Hide) notes$/ })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Notes to show" })).getByRole("button", {
        name: /^Linen dress/,
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Notes while offline", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
  let online = true;

  beforeEach(() => {
    online = true;
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  });

  afterEach(() => {
    if (original) Object.defineProperty(navigator, "onLine", original);
    else Reflect.deleteProperty(navigator, "onLine");
  });

  it("keeps the notes readable but takes away Edit notes and its buttons", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Still readable" });
    const user = userEvent.setup();
    const notes = await openNotes(user);
    await within(notes).findByText("Still readable");

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(within(notes).getByText("Still readable")).toBeVisible();
    expect(within(notes).getByText("Notes are read-only while offline.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit notes" })).not.toBeInTheDocument();
    expect(within(notes).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(within(notes).getByRole("button", { name: "Show in PDF, page 1" })).toBeVisible();
  });
});
