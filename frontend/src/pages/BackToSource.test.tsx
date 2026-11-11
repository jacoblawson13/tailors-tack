import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http } from "msw";

import {
  fake,
  seedClipOnBoard,
  seedNote,
  seedPatterns,
  seedProject,
  seedUser,
} from "../test/handlers";
import { scrollMiddleTo } from "../test/intersectionObserver";
import { renderRoute } from "../test/render";
import { scrollIntoView } from "../test/scroll";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// Backlog item 8: from a clip or a note, one tap opens the PDF at its page.

// In a fresh fake the user is id 1, so her first pattern is id 2.
const PATTERN = 2;

function seedOwnPatterns(count = 1): void {
  seedPatterns(count, seedUser().id);
}

function patternId(index: number): number {
  const pattern = fake.patterns[index];
  if (!pattern) throw new Error(`Expected seeded pattern at index ${String(index)}.`);
  return pattern.id;
}

const page = (pageNumber: number) =>
  screen.findByRole("figure", { name: `Page ${String(pageNumber)} of 3` });

/** The dashed outline of a clip on a page. */
const outlineOf = (figure: HTMLElement, title: string) =>
  within(figure).queryByRole("img", { name: `Where “${title}” was clipped` });

const anyOutline = (figure: HTMLElement) =>
  within(figure).queryByRole("img", { name: /was clipped$/ });

async function openBoard(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN)}`);
  await user.click(await screen.findByRole("button", { name: "Clips" }));
  await user.click(screen.getByRole("button", { name: "Whiteboard" }));
}

/** On the whiteboard: open a clip's options and press Show in file. */
async function showClipInPdf(user: UserEvent, label: string) {
  await user.click(await screen.findByRole("button", { name: label }));
  await user.click(screen.getByRole("button", { name: `Show in file, ${label}` }));
}

describe("Show in file from a clip on the whiteboard", () => {
  it("opens the PDF at the clip's page with the clipped area outlined and in view", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    const user = userEvent.setup();
    await openBoard(user);

    await showClipInPdf(user, "Collar, page 3");

    expect(screen.getByRole("button", { name: "File" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("region", { name: "Clips" })).not.toBeInTheDocument();
    const third = await page(3);
    const outline = outlineOf(third, "Collar");
    expect(outline).toBeInTheDocument();
    expect(scrollIntoView.mock.contexts).toContain(third);
    expect(scrollIntoView.mock.contexts).toContain(outline);
    expect(screen.getByText("Page 3 of 3")).toBeVisible();
    // Said in words, not only by the outline's colour, and where focus lands.
    expect(screen.getByText("Showing “Collar” on page 3.")).toHaveFocus();
  });

  it("works from the keyboard alone", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);

    (await screen.findByRole("button", { name: "Collar, page 2" })).focus();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(screen.getByRole("button", { name: "Show in file, Collar, page 2" })).toHaveFocus();
    await user.keyboard("{Enter}");

    const second = await page(2);
    expect(outlineOf(second, "Collar")).toBeInTheDocument();
    expect(scrollIntoView.mock.contexts).toContain(second);
    expect(screen.getByText("Showing “Collar” on page 2.")).toHaveFocus();
  });

  it("scrolls to page 1 too, which a plain reopen on page 1 never needs", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Front", page_number: 1 });
    const user = userEvent.setup();
    await openBoard(user);

    await showClipInPdf(user, "Front, page 1");

    const first = await page(1);
    expect(scrollIntoView.mock.contexts).toContain(first);
    expect(outlineOf(first, "Front")).toBeInTheDocument();
  });

  it("goes to each clip's own page and area in turn, never the last one's", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    seedClipOnBoard(PATTERN, { title: "Cuff", page_number: 3, x: 0.5, y: 0.6 });
    const user = userEvent.setup();
    await openBoard(user);

    await showClipInPdf(user, "Collar, page 2");
    expect(outlineOf(await page(2), "Collar")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    scrollIntoView.mockClear();
    await showClipInPdf(user, "Cuff, page 3");

    const second = await page(2);
    const third = await page(3);
    const cuff = outlineOf(third, "Cuff");
    expect(cuff).toHaveStyle({ left: "50%", top: "60%" });
    expect(anyOutline(second)).not.toBeInTheDocument();
    expect(scrollIntoView.mock.contexts).toContain(third);
    expect(scrollIntoView.mock.contexts).not.toContain(second);
    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("drops the outline and message once she reads on to another page", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 2");
    const second = await page(2);
    expect(outlineOf(second, "Collar")).toBeInTheDocument();

    scrollMiddleTo(await page(3));

    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
    expect(anyOutline(second)).not.toBeInTheDocument();
    expect(screen.queryByText("Showing “Collar” on page 2.")).not.toBeInTheDocument();
  });

  it.each(["Clip an area", "Draw"])("drops the outline when she turns on %s", async (tool) => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 2");
    const second = await page(2);
    expect(outlineOf(second, "Collar")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: tool }));

    expect(anyOutline(second)).not.toBeInTheDocument();
    // Turning it off again does not bring it back.
    await user.click(screen.getByRole("button", { name: tool }));
    expect(anyOutline(second)).not.toBeInTheDocument();
  });

  it("switching to Clips and back resumes where she was, not at the clip", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 3");
    scrollMiddleTo(await page(2));
    expect(await screen.findByText("Page 2 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    scrollIntoView.mockClear();
    await user.click(screen.getByRole("button", { name: "File" }));

    const second = await page(2);
    expect(scrollIntoView.mock.contexts).toContain(second);
    expect(scrollIntoView.mock.contexts).not.toContain(await page(3));
    expect(anyOutline(await page(3))).not.toBeInTheDocument();
  });
});

describe("Show in file from the whole-library clip results", () => {
  it("opens the clip's own pattern in the PDF view at its page, outlined", async () => {
    seedOwnPatterns(2);
    const second = patternId(1);
    seedClipOnBoard(second, { title: "Collar", page_number: 3 });
    // She last left this pattern on its Clips view; the jump still opens the PDF.
    window.localStorage.setItem(`pattern-clipper:pattern:${String(second)}:view`, "clips");
    const user = userEvent.setup();
    const { router } = renderRoute("/patterns?view=clips");

    await user.click(await screen.findByRole("button", { name: "Show in file, Collar, page 3" }));

    expect(await screen.findByRole("heading", { name: "Pattern 2" })).toBeVisible();
    expect(await screen.findByRole("button", { name: "File" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const third = await page(3);
    expect(await within(third).findByRole("img", { name: "Where “Collar” was clipped" })).toBe(
      outlineOf(third, "Collar"),
    );
    expect(scrollIntoView.mock.contexts).toContain(third);
    expect(scrollIntoView.mock.contexts).toContain(outlineOf(third, "Collar"));
    expect(screen.getByText("Showing “Collar” on page 3.")).toBeVisible();
    // Used once: reloading would resume her place, not jump back to the clip.
    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(router.state.location.pathname).toBe(`/patterns/${String(second)}`);
  });

  it("says it is finding the clip, then outlines it when it arrives", async () => {
    seedOwnPatterns();
    const clip = seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    server.use(
      http.get("*/api/v1/patterns/:id/clips/:clipId", async () => {
        await delay(50);
        return undefined; // Fall through to the normal handler.
      }),
    );
    renderRoute(`/patterns/${String(PATTERN)}?page=3&clip=${String(clip.id)}`);

    expect(await screen.findByText("Finding your clip on page 3…")).toBeVisible();
    const third = await page(3);
    expect(scrollIntoView.mock.contexts).toContain(third);
    const outline = await within(third).findByRole("img", { name: "Where “Collar” was clipped" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(outline);
    });
    expect(screen.getByText("Showing “Collar” on page 3.")).toBeVisible();
  });

  it("opens the page without an outline when the clip isn't in this pattern", async () => {
    seedOwnPatterns(2);
    // Her own clip, but from her other pattern: the API answers 404.
    const elsewhere = seedClipOnBoard(patternId(1), { title: "Elsewhere", page_number: 2 });
    renderRoute(`/patterns/${String(PATTERN)}?page=2&clip=${String(elsewhere.id)}`);

    expect(
      await screen.findByText(/^We couldn’t show that clip\. .*This is page 2\.$/),
    ).toBeVisible();
    const second = await page(2);
    expect(scrollIntoView.mock.contexts).toContain(second);
    expect(anyOutline(second)).not.toBeInTheDocument();
  });

  it("ignores a link whose page or clip isn't a number, and opens as usual", async () => {
    seedOwnPatterns();
    const { router } = renderRoute(`/patterns/${String(PATTERN)}?page=two&clip=5`);

    expect(await screen.findByRole("figure", { name: "Page 1 of 3" })).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeVisible();
    expect(screen.queryByText(/your clip|that clip/)).not.toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
  });

  it("lands on the clip's page after a slow PDF download", async () => {
    seedOwnPatterns();
    const clip = seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    server.use(
      http.get("*/api/v1/patterns/:id/file", async () => {
        await delay(50);
        return undefined; // Fall through to the normal handler.
      }),
    );
    renderRoute(`/patterns/${String(PATTERN)}?page=3&clip=${String(clip.id)}`);

    expect(await screen.findByText("Downloading the file…")).toBeVisible();
    const third = await page(3);
    expect(await within(third).findByRole("img", { name: "Where “Collar” was clipped" })).toBe(
      outlineOf(third, "Collar"),
    );
    expect(scrollIntoView.mock.contexts).toContain(third);
  });
});

describe("Show in file from a note beside the PDF", () => {
  async function openNotes(user: UserEvent) {
    renderRoute(`/patterns/${String(PATTERN)}`);
    await user.click(await screen.findByRole("button", { name: "Edit notes" }));
  }

  it("brings the note's page into view", async () => {
    seedOwnPatterns();
    seedNote(PATTERN, { page_number: 3, body: "Ease the sleeve" });
    const user = userEvent.setup();
    await openNotes(user);
    const third = await page(3);
    scrollMiddleTo(third);
    await screen.findByText("Ease the sleeve");
    scrollIntoView.mockClear();

    await user.click(screen.getByRole("button", { name: "Show in file, page 3" }));

    expect(scrollIntoView.mock.contexts).toContain(third);
    expect(screen.getByRole("complementary", { name: "Other notes, page 3" })).toBeVisible();
  });

  it("takes her back to the page of a note she's writing beside, by keyboard", async () => {
    seedOwnPatterns();
    const selected = seedProject(PATTERN, { name: "Dress project" });
    seedNote(PATTERN, { page_number: 3, body: "Ease the sleeve", project_id: selected.id });
    const user = userEvent.setup();
    await openNotes(user);
    const third = await page(3);
    scrollMiddleTo(third);
    await screen.findByText("Ease the sleeve");
    // Writing a note keeps the sidebar on page 3 while she scrolls back to page 1.
    await user.click(screen.getByRole("button", { name: "Add a note for Dress project" }));
    scrollMiddleTo(await page(1));
    expect(await screen.findByText(/^You’re reading page 1\./)).toBeVisible();
    scrollIntoView.mockClear();

    screen.getByRole("button", { name: "Show in file, page 3" }).focus();
    await user.keyboard("{Enter}");

    expect(scrollIntoView.mock.contexts).toContain(third);
    expect(screen.getByText("Page 3 of 3")).toBeVisible();
    expect(screen.queryByText(/^You’re reading page/)).not.toBeInTheDocument();
  });
});

// Team addition to item 8: after checking a clip's context, one tap back to the clips.
describe("Back to clips", () => {
  it("returns to the default list with that clip open, in view and focused", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    seedClipOnBoard(PATTERN, { title: "Cuff", page_number: 3 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Cuff, page 3");
    scrollIntoView.mockClear();

    await user.click(screen.getByRole("button", { name: "Back to clips" }));

    expect(screen.getByRole("button", { name: "Clips" })).toHaveAttribute("aria-pressed", "true");
    const cuff = await screen.findByRole("button", { name: "Cuff, page 3" });
    expect(cuff).toHaveFocus();
    expect(cuff).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "Details for Cuff" })).toBeVisible();
    expect(screen.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(scrollIntoView.mock.contexts).toContain(cuff);
    expect(screen.queryByRole("group", { name: "Details for Collar" })).not.toBeInTheDocument();
  });

  it("stays while she reads around the page, after the outline has gone", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 2");

    scrollMiddleTo(await page(3));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
    expect(anyOutline(await page(2))).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to clips" }));
    expect(await screen.findByRole("button", { name: "Collar, page 2" })).toHaveFocus();
  });

  it("works from the keyboard: the next Tab after the jump reaches it", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 2");
    expect(screen.getByText("Showing “Collar” on page 2.")).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("button", { name: "Back to clips" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("button", { name: "Collar, page 2" })).toHaveFocus();
  });

  it("goes once she switches views herself, and the board then opens as usual", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 2 });
    const user = userEvent.setup();
    await openBoard(user);
    await showClipInPdf(user, "Collar, page 2");

    await user.click(screen.getByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    expect(screen.queryByRole("group", { name: "Details for Collar" })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Collar, page 2" })).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: "File" }));

    await page(1);
    expect(screen.queryByRole("button", { name: "Back to clips" })).not.toBeInTheDocument();
  });

  it("isn't offered when she didn't come from the clips", async () => {
    seedOwnPatterns();
    const clip = seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    // A pasted or reloaded link carries the clip but not where she came from.
    renderRoute(`/patterns/${String(PATTERN)}?page=3&clip=${String(clip.id)}`);

    expect(await screen.findByText("Showing “Collar” on page 3.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Back to clips" })).not.toBeInTheDocument();
  });

  it("returns to the same library results with that clip in view and focused", async () => {
    seedOwnPatterns(2);
    const second = patternId(1);
    seedClipOnBoard(second, { title: "Collar", page_number: 3 });
    seedClipOnBoard(second, { title: "Cuff", page_number: 2 });
    const user = userEvent.setup();
    const { router } = renderRoute("/patterns?view=clips&q=Collar");
    await user.click(await screen.findByRole("button", { name: "Show in file, Collar, page 3" }));
    await page(3);

    await user.click(screen.getByRole("button", { name: "Back to clips" }));
    // Leaving the pattern asks first, as every way out does (backlog item 6).
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    const button = await screen.findByRole("button", { name: "Show in file, Collar, page 3" });
    expect(router.state.location.pathname).toBe("/patterns");
    expect(new URLSearchParams(router.state.location.search).get("q")).toBe("Collar");
    expect(screen.queryByRole("button", { name: /Cuff/ })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
    expect(scrollIntoView.mock.contexts).toContain(button);
    // Used once: a later search or reload does not pull focus back here.
    await waitFor(() => {
      expect(router.state.location.state).toBeNull();
    });
  });

  it("stays in the pattern, still offering the way back, if she keeps reading", async () => {
    seedOwnPatterns();
    seedClipOnBoard(PATTERN, { title: "Collar", page_number: 3 });
    const user = userEvent.setup();
    const { router } = renderRoute("/patterns?view=clips");
    await user.click(await screen.findByRole("button", { name: "Show in file, Collar, page 3" }));
    await page(3);

    await user.click(screen.getByRole("button", { name: "Back to clips" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep reading" }));

    expect(router.state.location.pathname).toBe(`/patterns/${String(PATTERN)}`);
    expect(screen.getByRole("button", { name: "Back to clips" })).toBeVisible();
  });
});
