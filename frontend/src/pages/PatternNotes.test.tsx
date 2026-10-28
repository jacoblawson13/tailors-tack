import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http } from "msw";

import { error, fake, seedNote, seedPatterns, seedUser } from "../test/handlers";
import { scrollMiddleTo } from "../test/intersectionObserver";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;
const NOTES_URL = "*/api/v1/patterns/:id/notes";

function seedOwnPattern(): void {
  const owner = seedUser();
  seedPatterns(1, owner.id);
}

/** Open the pattern and the notes sidebar. Returns the sidebar. */
async function openNotes(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN)}`);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  return screen.getByRole("complementary", { name: /^Notes for page/ });
}

async function scrollToPage(pageNumber: number) {
  scrollMiddleTo(await screen.findByRole("figure", { name: `Page ${String(pageNumber)} of 3` }));
}

const sidebar = () => screen.getByRole("complementary", { name: /^Notes for page/ });

describe("Opening the notes sidebar", () => {
  it("is closed at first, and the Notes button opens and closes it", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);

    const toggle = await screen.findByRole("button", { name: "Notes" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("complementary", { name: "Notes for page 1" })).toBeVisible();

    await user.click(toggle);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.getAllByRole("figure")).toHaveLength(3);
  });

  it("says it is loading until the notes arrive", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Arrived" });
    server.use(
      http.get(NOTES_URL, async () => {
        await delay(50);
        return undefined; // Fall through to the normal handler.
      }),
    );
    const user = userEvent.setup();
    const notes = await openNotes(user);

    expect(within(notes).getByText("Loading notes…")).toBeVisible();
    expect(await within(notes).findByText("Arrived")).toBeVisible();
  });

  it("says when the page has no notes", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 2, body: "Only on page 2" });
    const user = userEvent.setup();
    const notes = await openNotes(user);

    expect(await within(notes).findByText("No notes on this page yet.")).toBeVisible();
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
    expect(items.map((item) => item.querySelector("p")?.textContent)).toEqual([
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

    expect(screen.getByRole("heading", { name: "Notes for page 2" })).toBeVisible();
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

    expect(await screen.findByRole("heading", { name: "Notes for page 3" })).toBeVisible();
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

    expect(await screen.findByRole("heading", { name: "Notes for page 3" })).toBeVisible();
    expect(await within(notes).findByText("Page 3 note")).toBeVisible();
    expect(within(notes).queryByText("Page 1 note")).not.toBeInTheDocument();
  });
});

describe("Cross-device notes (AT-5.3)", () => {
  it("shows a note created on one device when the same account opens the pattern on another", async () => {
    seedOwnPattern();
    const user = userEvent.setup();

    const firstDevice = renderRoute(`/patterns/${String(PATTERN)}`);

    await user.click(await screen.findByRole("button", { name: "Notes" }));
    const firstNotes = screen.getByRole("complementary", { name: /^Notes for page/ });

    await user.click(within(firstNotes).getByRole("button", { name: "Add a note" }));
    await user.type(within(firstNotes).getByLabelText("New note for page 1"), "Made on the laptop");
    await user.click(within(firstNotes).getByRole("button", { name: "Save note" }));

    expect(await within(firstNotes).findByText("Made on the laptop")).toBeVisible();

    firstDevice.unmount();
    window.localStorage.clear();

    renderRoute(`/patterns/${String(PATTERN)}`);

    const secondDeviceNotesButton = await screen.findByRole("button", { name: "Notes" });
    expect(secondDeviceNotesButton).toHaveAttribute("aria-pressed", "false");

    await user.click(secondDeviceNotesButton);

    const secondNotes = screen.getByRole("complementary", {
      name: /^Notes for page/,
    });

    expect(await within(secondNotes).findByText("Made on the laptop")).toBeVisible();
  });
});

describe("Adding a note (AT-5.1)", () => {
  it("saves a note for the current page and shows it in the sidebar", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);
    await scrollToPage(2);

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    const box = within(notes).getByLabelText("New note for page 2");
    expect(box).toHaveFocus();
    await user.type(box, "  Used a 1 cm seam allowance  ");
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(await within(notes).findByText("Note saved.")).toHaveFocus();
    expect(within(notes).getByText("Used a 1 cm seam allowance")).toBeVisible();
    expect(within(notes).queryByLabelText("New note for page 2")).not.toBeInTheDocument();
    expect(fake.notes.map(({ page_number, body }) => ({ page_number, body }))).toEqual([
      { page_number: 2, body: "Used a 1 cm seam allowance" },
    ]);
  });

  it("keeps the note on the page she started it on, even if she scrolls on", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { page_number: 2, body: "Page 2 note" });
    const user = userEvent.setup();
    const notes = await openNotes(user);
    await within(notes).findByText("No notes on this page yet.");

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    await user.type(within(notes).getByLabelText("New note for page 1"), "Fold line");
    await scrollToPage(2);

    expect(screen.getByRole("heading", { name: "Notes for page 1" })).toBeVisible();
    expect(
      within(notes).getByText(
        "You’re reading page 2. Finish with this note to see that page’s notes.",
      ),
    ).toBeVisible();

    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(await screen.findByRole("heading", { name: "Notes for page 2" })).toBeVisible();
    expect(await within(sidebar()).findByText("Page 2 note")).toBeVisible();
    expect(fake.notes.at(-1)).toMatchObject({ page_number: 1, body: "Fold line" });
  });

  it("refuses an empty note, with the message tied to the box", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    await user.type(within(notes).getByLabelText("New note for page 1"), "   ");
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    const box = within(notes).getByLabelText("New note for page 1");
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

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    await user.paste("x".repeat(2001));
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(within(notes).getByLabelText("New note for page 1")).toHaveAccessibleDescription(
      expect.stringContaining("Notes can be at most 2,000 characters. This one has 2,001."),
    );
    expect(fake.notes).toEqual([]);
  });

  it("keeps what she wrote when the save fails", async () => {
    seedOwnPattern();
    server.use(http.post(NOTES_URL, () => error(500, "server_error", "The server had a problem.")));
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    await user.type(within(notes).getByLabelText("New note for page 1"), "Don't lose me");
    await user.click(within(notes).getByRole("button", { name: "Save note" }));

    expect(await within(notes).findByRole("alert")).toHaveTextContent(
      "The note wasn’t saved. The server had a problem.",
    );
    expect(within(notes).getByLabelText("New note for page 1")).toHaveValue("Don't lose me");
  });

  it("throws the draft away on Escape and returns focus to Add a note", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const notes = await openNotes(user);

    await user.click(within(notes).getByRole("button", { name: "Add a note" }));
    await user.type(within(notes).getByLabelText("New note for page 1"), "Never mind");
    await user.keyboard("{Escape}");

    expect(within(notes).queryByLabelText("New note for page 1")).not.toBeInTheDocument();
    expect(within(notes).getByRole("button", { name: "Add a note" })).toHaveFocus();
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
