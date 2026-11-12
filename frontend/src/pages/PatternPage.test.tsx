import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { fakePdf } from "../test/fakePdf";
import { error, fake, seedPatterns, seedProject, seedUser, TEST_PASSWORD } from "../test/handlers";
import { scrollMiddleTo } from "../test/intersectionObserver";
import { renderRoute } from "../test/render";
import { scrollIntoView } from "../test/scroll";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

/** Sewist A, signed in, with one pattern. Returns that pattern's viewer URL. */
function seedOwnPattern(): string {
  const owner = seedUser();
  seedPatterns(1, owner.id);
  return "/patterns/2"; // The user is id 1 and the pattern id 2 in the fresh fake.
}

function seededPattern(index: number) {
  const pattern = fake.patterns[index];
  if (!pattern) {
    throw new Error(`Expected seeded pattern at index ${String(index)}.`);
  }
  return pattern;
}

describe("Pattern page", () => {
  it("shows a loading message while the pattern loads", async () => {
    const url = seedOwnPattern();
    server.use(
      http.get("*/api/v1/patterns/:id", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute(url);

    expect(await screen.findByText("Loading the pattern…")).toHaveAttribute("role", "status");
  });

  it("shows the title, designer and every page of the PDF in order", async () => {
    const url = seedOwnPattern();
    fakePdf.pageCount = 24;
    renderRoute(url);

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.getByText("by Elliott Makes")).toBeVisible();
    const pages = await screen.findAllByRole("figure");
    expect(pages).toHaveLength(24);
    expect(pages.map((page) => page.getAttribute("aria-label"))).toEqual(
      Array.from({ length: 24 }, (_, i) => `Page ${String(i + 1)} of 24`),
    );
    expect(screen.getByText("Page 1 of 24")).toBeVisible();
  });

  it("places metadata disclosures side by side without moving the reader", async () => {
    const url = seedOwnPattern();
    renderRoute(url);
    const tagsButton = await screen.findByRole("button", { name: "Designer Tags" });
    const tags = tagsButton.closest("section");
    expect(tags?.parentElement).toHaveClass("xl:grid", "xl:grid-cols-2");
    expect(await screen.findByRole("region", { name: "File pages" })).toBeInTheDocument();
  });

  it("shows Designer Tags expanded by default and preserves selections when collapsed", async () => {
    const url = seedOwnPattern();
    seededPattern(0).designer_tags = ["Bridal", "Couture"];
    seedProject(2, { name: "Wedding" });
    const user = userEvent.setup();
    const first = renderRoute(url);

    const projects = await screen.findByRole("button", { name: "Projects" });
    const tags = screen.getByRole("button", { name: "Designer Tags" });
    expect(projects).toHaveAttribute("aria-expanded", "false");
    expect(tags).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: "Bridal" })).toBeChecked();
    await waitFor(() => {
      expect(projects).toHaveAccessibleDescription("Wedding");
    });
    expect(screen.queryByRole("button", { name: "Assign to project" })).not.toBeInTheDocument();

    await user.click(projects);
    expect(projects).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Assign to project" })).toBeVisible();

    await user.click(screen.getByRole("checkbox", { name: "Workwear" }));
    await user.click(tags);
    expect(tags).toHaveAttribute("aria-expanded", "false");
    expect(tags).toHaveAccessibleDescription("Bridal, Couture");
    expect(screen.queryByRole("checkbox", { name: "Workwear" })).not.toBeInTheDocument();
    await user.click(tags);
    expect(tags).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: "Workwear" })).toBeChecked();

    // This browser remembers she left Projects open, and Designer Tags open.
    first.unmount();
    renderRoute(url);
    expect(await screen.findByRole("button", { name: "Projects" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Designer Tags" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("asks whether to include drawings when she presses Print", async () => {
    const url = seedOwnPattern();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const user = userEvent.setup();
    renderRoute(url);

    const print = await screen.findByRole("button", { name: "Print" });
    await waitFor(() => {
      expect(print).toBeEnabled();
    });
    await user.click(print);
    const dialog = screen.getByRole("dialog", { name: `Print “${seededPattern(0).title}”` });
    await user.click(within(dialog).getByRole("button", { name: "Print with drawings" }));

    expect(open).toHaveBeenCalledWith(
      `/api/v1/patterns/${String(seededPattern(0).id)}/file?drawings=true`,
      "_blank",
      "noopener",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Focus goes back to Print, so a keyboard user carries on where they were.
    expect(print).toHaveFocus();
    open.mockRestore();
  });

  it("edits the title and designer after upload (product owner feedback)", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit “Pattern 1”" });
    const title = within(dialog).getByLabelText("Title");
    await user.clear(title);
    await user.type(title, "Chloe dress");
    await user.clear(within(dialog).getByLabelText("Designer (optional)"));
    await user.type(within(dialog).getByLabelText("Designer (optional)"), "Made for Mermaids");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved “Chloe dress”.")).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1, name: "Chloe dress" })).toBeVisible();
    expect(screen.getByText("by Made for Mermaids")).toBeVisible();
    expect([seededPattern(0).title, seededPattern(0).designer]).toEqual([
      "Chloe dress",
      "Made for Mermaids",
    ]);
  });

  it("keeps Edit details above the reader with either floating toolbar panel open", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);
    await user.click(await screen.findByRole("button", { name: "Draw" }));
    await user.click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByRole("button", { name: "Colors" })).toHaveAttribute("aria-expanded", "true");

    const assertDialogAboveReader = () => {
      const dialog = screen.getByRole("dialog", { name: "Edit “Pattern 1”" });
      const backdrop = dialog.parentElement;
      expect(backdrop?.parentElement).toBe(document.body);
      expect(backdrop).toHaveClass("z-[100]");
      expect(within(dialog).getByLabelText("Title")).toBeVisible();
    };

    await user.click(screen.getByRole("button", { name: "Edit details" }));
    assertDialogAboveReader();
    expect(screen.getByRole("button", { name: "Colors" }).closest(".sticky")).toHaveClass("z-[50]");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Edit “Pattern 1”" })).not.toBeInTheDocument();

    // The reader intentionally closes Colours when More opens. Check that case separately.
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Edit details" }));
    assertDialogAboveReader();
  });

  it("asks for a title before saving, tied to the title box", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    const title = screen.getByLabelText("Title");
    await user.clear(title);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(title).toHaveAccessibleDescription(expect.stringContaining("Enter a title."));
    expect(title).toHaveFocus();
    expect(seededPattern(0).title).toBe("Pattern 1");
  });

  it("shows on the title box that another pattern has that title (409)", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns/2");

    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    const title = screen.getByLabelText("Title");
    await user.clear(title);
    await user.type(title, "Pattern 2");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(title).toHaveAccessibleDescription(
        expect.stringContaining(
          "You already have a pattern called 'Pattern 2'. Choose a different title.",
        ),
      );
    });
    expect(title).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Edit “Pattern 1”" })).toBeVisible();
  });

  it("edits and saves Designer Tags, including a custom tag", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (pattern) pattern.designer_tags = ["Bridal"];
    const user = userEvent.setup();
    renderRoute("/patterns/2");

    expect(await screen.findByRole("button", { name: "Designer Tags" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(await screen.findByRole("checkbox", { name: "Bridal" })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Couture" }));
    await user.type(screen.getByLabelText("Custom Designer Tag"), "Made by Me");
    await user.click(screen.getByRole("button", { name: "Add tag" }));
    await user.click(screen.getByRole("button", { name: "Save Designer Tags" }));

    expect(await screen.findByText("Designer Tags saved.")).toHaveAttribute("role", "status");
    expect(pattern?.designer_tags).toEqual(["Bridal", "Couture", "Made by Me"]);
  });

  it("updates the page counter as she scrolls", async () => {
    const url = seedOwnPattern();
    renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    expect(screen.getByText("Page 1 of 3")).toBeVisible();

    scrollMiddleTo(third);

    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
  });

  it("updates the reading progress as she scrolls", async () => {
    const url = seedOwnPattern();
    renderRoute(url);

    const progress = await screen.findByRole("progressbar", {
      name: "Reading progress",
    });

    expect(progress).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByText("33%")).toBeInTheDocument();

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);

    await waitFor(() => {
      expect(progress).toHaveAttribute("aria-valuenow", "100");
    });

    expect(screen.getByLabelText("Reading progress: 100%").textContent).toContain("100%");
  });

  it("keeps PDF and Clips in the compact sticky reading toolbar while pages scroll", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    const view = screen.getByRole("group", { name: "View" });
    const toolbar = view.closest(".sticky");

    expect(toolbar).toHaveClass("top-[var(--app-header-height)]");
    expect(toolbar).toContainElement(screen.getByRole("button", { name: "Edit notes" }));
    expect(toolbar).toContainElement(screen.getByRole("button", { name: "Draw" }));
    expect(toolbar).toContainElement(screen.getByRole("button", { name: "Clip an area" }));
    expect(toolbar).toContainElement(screen.getByRole("progressbar", { name: "Reading progress" }));
    expect(screen.getByRole("progressbar", { name: "Reading progress" })).toHaveClass("h-0.5");
    expect(within(view).getByRole("button", { name: "File" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
    expect(screen.getByRole("group", { name: "View" })).toBe(view);

    await user.click(within(view).getByRole("button", { name: "Clips" }));
    expect(screen.getByRole("button", { name: "Clips" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "File" }));
    const reopenedView = screen.getByRole("group", { name: "View" });
    expect(reopenedView.closest(".sticky")).toContainElement(
      screen.getByRole("button", { name: "Edit notes" }),
    );
  });

  it("keeps active drawing tools compact without adding full-height hint or popup rows", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute("/patterns/2");
    await user.click(await screen.findByRole("button", { name: "Draw" }));

    const reader = screen.getByRole("toolbar", { name: "Reader controls" });
    const drawing = screen.getByRole("toolbar", { name: "Drawing tools" });
    const shell = reader.closest(".sticky");
    expect(reader).toHaveClass("flex-nowrap", "overflow-x-auto");
    const buttons = Array.from(reader.querySelectorAll<HTMLElement>("button"));
    expect(buttons.indexOf(screen.getByRole("button", { name: "Draw" }))).toBeLessThan(
      buttons.indexOf(screen.getByRole("button", { name: "More" })),
    );
    expect(drawing).toHaveClass("flex-nowrap", "overflow-x-auto");
    expect(shell).toHaveClass("2xl:flex-row");
    expect(shell).toContainElement(screen.getByRole("button", { name: "Undo" }));
    expect(shell).toContainElement(screen.getByRole("slider", { name: "Pen thickness" }));

    const more = screen.getByRole("button", { name: "More" });
    await user.click(more);
    const options = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(options).toHaveClass("absolute", "top-full");
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Colors" }));
    const palette = screen.getByRole("group", { name: "Quick pen colors" }).parentElement;
    expect(palette).toHaveClass("absolute", "top-full");
    expect(drawing).toContainElement(screen.getByRole("slider", { name: "Pen thickness" }));
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    expect(drawing).toContainElement(screen.getByRole("slider", { name: "Eraser size" }));
  });

  it("keeps secondary page controls folded into More without hiding the primary tools", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute("/patterns/2");
    await screen.findByRole("figure", { name: "Page 1 of 3" });

    const more = screen.getByRole("button", { name: "More" });
    const controls = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(controls).toHaveClass("hidden");
    expect(controls).toHaveAttribute("hidden");
    expect(screen.queryByRole("textbox", { name: "Go to page" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit notes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Draw" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Clip an area" })).toBeVisible();

    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(controls).not.toHaveClass("hidden");
    expect(screen.getByLabelText("Go to page")).toBeVisible();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeVisible();

    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(controls).toHaveClass("hidden");
  });

  it("saves the active page before signing out and restores that page on sign-in", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(3);

    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    const reopenedThird = await screen.findByRole("figure", { name: "Page 3 of 3" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(reopenedThird);
    });
    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("keeps the reader signed in when saving the page on sign-out fails", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);
    await screen.findByRole("figure", { name: "Page 3 of 3" });
    server.use(
      http.put("*/api/v1/patterns/:id/reading-position", () =>
        HttpResponse.json({ code: "server_error", message: "The server failed." }, { status: 500 }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t sign out because your reading position was not saved.",
    );
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(fake.signedInUserId).not.toBeNull();
  });

  it("remembers Edit notes and Clip mode after signing out and back in", async () => {
    const url = seedOwnPattern();
    seedProject(2, { name: "Dress project" });
    const user = userEvent.setup();
    renderRoute(url);

    const notes = await screen.findByRole("button", { name: "Edit notes" });
    const clipping = screen.getByRole("button", { name: "Clip an area" });

    await user.click(notes);
    await user.click(clipping);

    expect(notes).toHaveAttribute("aria-pressed", "true");
    expect(clipping).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();

    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();

    const reopenedNotes = await screen.findByRole("button", { name: "Edit notes" });
    const reopenedClipping = screen.getByRole("button", { name: "Clip an area" });

    expect(reopenedNotes).toHaveAttribute("aria-pressed", "true");
    expect(reopenedClipping).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Add a note for Dress project" })).toBeVisible();
  });

  it("restores Draw, tool, pen colour, thickness, zoom, and Edit notes after sign-out/sign-in", async () => {
    const url = seedOwnPattern();
    seedProject(2, { name: "Dress project" });
    const user = userEvent.setup();
    renderRoute(url);

    const notes = await screen.findByRole("button", { name: "Edit notes" });
    await user.click(notes);
    await user.click(screen.getByRole("button", { name: "Draw" }));
    await user.click(screen.getByRole("button", { name: "Colors" }));
    fireEvent.change(screen.getByLabelText("Color"), { target: { value: "#336699" } });
    await user.click(screen.getByRole("button", { name: "Colors" }));
    fireEvent.change(screen.getByRole("slider", { name: "Pen thickness" }), {
      target: { value: "0.008" },
    });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("125%")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(await screen.findByRole("button", { name: "Draw" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Edit notes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Add a note for Dress project" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Colors" }));
    expect(screen.getByLabelText("Color")).toHaveValue("#336699");
    await user.click(screen.getByRole("button", { name: "Pen" }));
    expect(screen.getByRole("slider", { name: "Pen thickness" })).toHaveValue("0.008");
    const reopenedMore = screen.getByRole("button", { name: "More" });
    if (reopenedMore.getAttribute("aria-expanded") === "false") {
      await user.click(reopenedMore);
    }
    expect(reopenedMore).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("125%")).toBeVisible();
  });

  it("opens a pattern on its saved reading page", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;

    renderRoute(url);

    const second = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(second);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();
  });

  it("saves the current page when the browser closes or reloads", async () => {
    const url = seedOwnPattern();
    const firstView = renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    await waitFor(() => {
      expect(seededPattern(0).last_viewed_page).toBe(3);
    });

    firstView.unmount();
    scrollIntoView.mockClear();
    renderRoute(url);

    const reopenedThird = await screen.findByRole("figure", { name: "Page 3 of 3" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(reopenedThird);
    });
  });

  it("replaces an older saved page when the browser closes on a later page", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;
    const firstView = renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    await waitFor(() => {
      expect(seededPattern(0).last_viewed_page).toBe(3);
    });

    firstView.unmount();
    scrollIntoView.mockClear();
    renderRoute(url);

    const reopenedThird = await screen.findByRole("figure", { name: "Page 3 of 3" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(reopenedThird);
    });
  });

  it("saves her place only when she says so, and reopens there later", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const firstView = renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    // Reading on is not saving.
    expect(seededPattern(0).last_viewed_page).toBeNull();

    await user.click(screen.getByRole("button", { name: "My library" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(within(dialog).getByText(/page 3/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(3);

    firstView.unmount();
    scrollIntoView.mockClear();

    renderRoute(url);

    const reopenedThird = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(reopenedThird);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("resets the next opening to page 1 when she chooses Leave", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;
    const user = userEvent.setup();
    const firstView = renderRoute(url);

    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 3 of 3" }));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "My library" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(within(dialog).getByText(/start from page 1 next time/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(1);

    firstView.unmount();
    scrollIntoView.mockClear();
    renderRoute(url);
    await screen.findByRole("figure", { name: "Page 1 of 3" });
    // The default opening page needs no programmatic jump; old page 2 must not be restored.
    expect(screen.getByText("Page 1 of 3")).toBeVisible();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does not navigate away when resetting the opening page fails", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;
    const user = userEvent.setup();
    renderRoute(url);
    await screen.findByRole("figure", { name: "Page 2 of 3" });

    server.use(
      http.put("*/api/v1/patterns/:id/reading-position", () =>
        HttpResponse.json({ code: "server_error", message: "Please retry." }, { status: 500 }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "My library" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "We couldn’t update your reading position. Something went wrong. Please try again.",
    );
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(2);
    expect(within(dialog).getByRole("button", { name: "Leave" })).toBeEnabled();
  });

  it.each([
    { name: "the back link", control: () => screen.getByRole("button", { name: "My library" }) },
    { name: "Projects", control: () => screen.getByRole("link", { name: "Projects" }) },
    { name: "Upload", control: () => screen.getByRole("link", { name: "Upload" }) },
    {
      name: "Tailor’s Tack",
      control: () => screen.getByRole("link", { name: "Tailor’s Tack" }),
    },
  ])("asks to save her place before leaving through $name", async ({ control }) => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const { router } = renderRoute(url);

    await screen.findByRole("figure", { name: "Page 1 of 3" });
    await user.click(control());

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep reading" }));

    expect(screen.queryByRole("dialog", { name: "Save your place?" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(router.state.location.pathname).toBe(url);
    expect(seededPattern(0).last_viewed_page).toBeNull();
  });

  it("asks to save her place before the browser's back button leaves", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const { router } = renderRoute("/patterns");

    await user.click(await screen.findByRole("link", { name: "Pattern 1" }));
    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 2 of 3" }));

    await act(() => router.navigate(-1));

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(router.state.location.pathname).toBe(url);
    await user.click(within(dialog).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(2);
  });

  it("keeps her page when she switches to Clips and back, without saving it", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 3 of 3" }));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Clips" }));
    scrollIntoView.mockClear();
    await user.click(screen.getByRole("button", { name: "File" }));

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(third);
    });
    expect(screen.queryByRole("dialog", { name: "Save your place?" })).not.toBeInTheDocument();
    expect(seededPattern(0).last_viewed_page).toBeNull();
  });

  describe("Cross-device reading position (AT-6.2 and AT-6.3)", () => {
    it("opens another device on the page saved by the first device", async () => {
      const url = seedOwnPattern();
      seededPattern(0).last_viewed_page = 2;

      const firstDevice = renderRoute(url);

      const firstDevicePage = await screen.findByRole("figure", {
        name: "Page 2 of 3",
      });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts).toContain(firstDevicePage);
      });

      firstDevice.unmount();
      window.localStorage.clear();
      scrollIntoView.mockClear();

      renderRoute(url);

      const secondDevicePage = await screen.findByRole("figure", {
        name: "Page 2 of 3",
      });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts).toContain(secondDevicePage);
      });

      expect(screen.getByText("Page 2 of 3")).toBeVisible();
    });

    it("uses a newer reading position saved from the second device", async () => {
      const url = seedOwnPattern();
      seededPattern(0).last_viewed_page = 2;

      const firstDevice = renderRoute(url);

      const firstDevicePage = await screen.findByRole("figure", {
        name: "Page 2 of 3",
      });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts).toContain(firstDevicePage);
      });

      firstDevice.unmount();
      window.localStorage.clear();
      scrollIntoView.mockClear();

      const secondDevice = renderRoute(url);

      const thirdPage = await screen.findByRole("figure", {
        name: "Page 3 of 3",
      });

      scrollMiddleTo(thirdPage);
      expect(await screen.findByText("Page 3 of 3")).toBeVisible();

      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });

      await waitFor(() => {
        expect(seededPattern(0).last_viewed_page).toBe(3);
      });

      secondDevice.unmount();
      window.localStorage.clear();
      scrollIntoView.mockClear();

      renderRoute(url);

      const reopenedThirdPage = await screen.findByRole("figure", {
        name: "Page 3 of 3",
      });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts).toContain(reopenedThirdPage);
      });

      expect(screen.getByText("Page 3 of 3")).toBeVisible();
    });
  });

  it("keeps reading positions separate for different patterns", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);

    seededPattern(0).last_viewed_page = 2;
    seededPattern(1).last_viewed_page = 3;

    const firstView = renderRoute("/patterns/2");

    const firstSavedPage = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(firstSavedPage);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();

    firstView.unmount();
    scrollIntoView.mockClear();

    renderRoute("/patterns/3");

    const secondSavedPage = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(secondSavedPage);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("keeps reading positions separate for different users", async () => {
    const sewistA = seedUser({ signedIn: false, username: "sewist_a" });
    seedPatterns(1, sewistA.id);
    seededPattern(0).last_viewed_page = 2;

    const sewistB = seedUser({ username: "sewist_b" });
    seedPatterns(1, sewistB.id);
    seededPattern(1).last_viewed_page = 3;

    const sewistBPatternId = seededPattern(1).id;
    const sewistApatternId = seededPattern(0).id;

    const sewistBView = renderRoute(`/patterns/${String(sewistBPatternId)}`);

    const sewistBPage = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(sewistBPage);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();

    sewistBView.unmount();
    scrollIntoView.mockClear();

    fake.signedInUserId = sewistA.id;
    renderRoute(`/patterns/${String(sewistApatternId)}`);

    const sewistAPage = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(sewistAPage);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();
  });

  it("says another user's pattern is not found, and never shows it", async () => {
    const other = seedUser({ signedIn: false, username: "sewist_a" });
    seedPatterns(1, other.id);
    seedUser({ username: "sewist_b" });
    renderRoute("/patterns/2");

    expect(await screen.findByRole("heading", { name: "Pattern not found" })).toBeVisible();
    expect(screen.queryByText("Pattern 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to my patterns" })).toHaveAttribute(
      "href",
      "/patterns",
    );
  });

  it.each(["0", "abc", "1.5"])("treats the address /patterns/%s as not found", async (id) => {
    seedUser();
    renderRoute(`/patterns/${id}`);

    expect(await screen.findByRole("heading", { name: "Pattern not found" })).toBeVisible();
  });

  it("sends a signed-out visitor to sign in", async () => {
    renderRoute("/patterns/2");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  it("shows an error with a retry that works when the pattern fails to load", async () => {
    const url = seedOwnPattern();
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id", () => {
        if (fail) return error(500, "server_error", "The server failed.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load this pattern. The server failed.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an error with a retry that works when the PDF fails to download", async () => {
    const url = seedOwnPattern();
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        if (fail) return error(503, "service_unavailable", "Pattern Clipper is restarting.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn’t download the file. Pattern Clipper is restarting.",
    );
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
  });

  it("explains when the PDF cannot be opened, and tries again on request", async () => {
    const url = seedOwnPattern();
    fakePdf.failToOpen = true;
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t open this file. It may be damaged");
    expect(fakePdf.opened).toBe(1);

    fakePdf.failToOpen = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
    expect(fakePdf.opened).toBe(2);
  });

  it("marks a single page that cannot be shown and keeps the others", async () => {
    const url = seedOwnPattern();
    fakePdf.brokenPages = new Set([2]);
    renderRoute(url);

    const second = await screen.findByRole("figure", { name: "Page 2 of 3" });
    expect(await within(second).findByRole("alert")).toHaveTextContent("Page 2 couldn’t be shown.");
    const first = screen.getByRole("figure", { name: "Page 1 of 3" });
    expect(within(first).queryByRole("alert")).not.toBeInTheDocument();
  });

  describe("zoom", () => {
    it("pinch-zooms while simply reading, without enabling Draw", async () => {
      const url = seedOwnPattern();
      renderRoute(url);
      const page = await screen.findByRole("figure", { name: "Page 1 of 3" });
      const viewport = screen.getByRole("region", { name: "File pages" });
      const canvas = page.querySelector("canvas");
      if (!canvas) throw new Error("Missing PDF canvas");
      const one = { identifier: 1, clientX: 100, clientY: 200 };
      const two = { identifier: 2, clientX: 200, clientY: 200 };
      const scrolling = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
      try {
        const start = fireEvent.touchStart(canvas, { touches: [one, two] });
        expect(start).toBe(false); // The two-finger gesture cancels native page zoom.
        act(() => {
          fireEvent.touchMove(canvas, { touches: [one, { ...two, clientX: 300 }] });
          fireEvent.touchEnd(canvas, { touches: [] });
        });
        expect(page).toHaveStyle({ width: "200%" });
        expect(viewport).toBeInTheDocument();
        expect(screen.queryByRole("application")).not.toBeInTheDocument();
        expect(window.localStorage.getItem("pattern-clipper:pattern:2:zoom")).toBe("5");
      } finally {
        scrolling.mockRestore();
      }
    });

    it("recovers a pinch in reading mode when Safari omits touchstart", async () => {
      renderRoute(seedOwnPattern());
      const page = await screen.findByRole("figure", { name: "Page 1 of 3" });
      const canvas = page.querySelector("canvas");
      if (!canvas) throw new Error("Missing PDF canvas");
      const one = { identifier: 1, clientX: 100, clientY: 200 };
      const two = { identifier: 2, clientX: 200, clientY: 200 };
      const scrolling = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
      try {
        act(() => {
          fireEvent.touchMove(canvas, { touches: [one, two] });
          fireEvent.touchMove(canvas, { touches: [one, { ...two, clientX: 300 }] });
          fireEvent.touchEnd(canvas, { touches: [] });
        });
        expect(page).toHaveStyle({ width: "200%" });
      } finally {
        scrolling.mockRestore();
      }
    });

    it("pinch-zooms in Clip mode without saving a stray clipping area", async () => {
      renderRoute(seedOwnPattern());
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Clip an area" }));
      const target = screen.getByRole("application", { name: "Select an area on page 1" });
      const page = screen.getByRole("figure", { name: "Page 1 of 3" });
      const one = { identifier: 1, clientX: 100, clientY: 200 };
      const two = { identifier: 2, clientX: 200, clientY: 200 };
      const scrolling = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
      try {
        act(() => {
          fireEvent.touchStart(target, { touches: [one, two] });
          fireEvent.touchMove(target, { touches: [one, { ...two, clientX: 300 }] });
          fireEvent.touchEnd(target, { touches: [] });
        });
        expect(page).toHaveStyle({ width: "200%" });
        expect(screen.getByRole("button", { name: "Clip an area" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        expect(screen.queryByRole("form", { name: "Save this clip" })).not.toBeInTheDocument();
      } finally {
        scrolling.mockRestore();
      }
    });

    it("zooms in and out in steps, and returns to the page's full width", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);

      const first = await screen.findByRole("figure", { name: "Page 1 of 3" });
      await user.click(screen.getByRole("button", { name: "More" }));
      const zoom = screen.getByRole("group", { name: "Zoom" });
      expect(within(zoom).getByText("100%")).toBeVisible();
      expect(first).toHaveStyle({ width: "100%" });
      expect(screen.getByRole("button", { name: "Fit width" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(within(zoom).getByText("125%")).toBeVisible();
      expect(first).toHaveStyle({ width: "125%" });

      await user.click(screen.getByRole("button", { name: "Zoom out" }));
      await user.click(screen.getByRole("button", { name: "Zoom out" }));
      expect(within(zoom).getByText("75%")).toBeVisible();
      expect(first).toHaveStyle({ width: "75%" });

      await user.click(screen.getByRole("button", { name: "Fit width" }));
      expect(within(zoom).getByText("100%")).toBeVisible();
      expect(first).toHaveStyle({ width: "100%" });
    });

    it("stops at 300% and at 50%", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findByRole("figure", { name: "Page 1 of 3" });
      await user.click(screen.getByRole("button", { name: "More" }));
      const zoomIn = screen.getByRole("button", { name: "Zoom in" });
      const zoomOut = screen.getByRole("button", { name: "Zoom out" });

      for (let i = 0; i < 5; i++) await user.click(zoomIn);
      expect(screen.getByText("300%")).toBeVisible();
      expect(zoomIn).toBeDisabled();
      expect(zoomOut).toBeEnabled();

      await user.click(screen.getByRole("button", { name: "Fit width" }));
      for (let i = 0; i < 2; i++) await user.click(zoomOut);
      expect(screen.getByText("50%")).toBeVisible();
      expect(zoomOut).toBeDisabled();
      expect(zoomIn).toBeEnabled();
    });

    it("keeps her on the page she was reading", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
      scrollMiddleTo(third);
      // She is reading page 3 before she zooms.
      expect(await screen.findByText("Page 3 of 3")).toBeVisible();

      await user.click(screen.getByRole("button", { name: "More" }));
      await user.click(screen.getByRole("button", { name: "Zoom in" }));

      expect(scrollIntoView.mock.contexts).toEqual([third]);
      expect(screen.getByText("Page 3 of 3")).toBeVisible();
    });
  });

  describe("more controls", () => {
    it("folds Go to page and zoom behind More, which says whether they are open", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      const more = await screen.findByRole("button", { name: "More" });

      // Zoom and page jump are folded at every viewport width.
      expect(more).toHaveAttribute("aria-expanded", "false");
      const folded = document.getElementById(more.getAttribute("aria-controls") ?? "");
      expect(folded).toContainElement(screen.getByLabelText("Go to page"));
      expect(folded).toContainElement(
        screen.getByRole("button", { name: "Zoom in", hidden: true }),
      );

      await user.click(more);

      expect(more).toHaveAttribute("aria-expanded", "true");
    });
  });

  describe("go to page", () => {
    it("jumps to the page she types", async () => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 24;
      const user = userEvent.setup();
      renderRoute(url);
      const target = await screen.findByRole("figure", { name: "Page 17 of 24" });

      await user.click(screen.getByRole("button", { name: "More" }));
      await user.type(screen.getByLabelText("Go to page"), "17{Enter}");

      expect(scrollIntoView.mock.contexts).toEqual([target]);
      expect(screen.getByText("Page 17 of 24")).toBeVisible();
      expect(screen.getByLabelText("Go to page")).toHaveValue("");
    });

    it.each([
      ["0", "This pattern has 24 pages. Enter a number from 1 to 24."],
      ["25", "This pattern has 24 pages. Enter a number from 1 to 24."],
      ["abc", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      ["2.5", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      ["-3", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      [" ", "Enter a page number. Enter a number from 1 to 24."],
    ])("refuses %j, explains why, and stays put", async (typed, message) => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 24;
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");
      await user.click(screen.getByRole("button", { name: "More" }));
      const box = screen.getByLabelText("Go to page");

      await user.type(box, typed);
      await user.click(screen.getByRole("button", { name: "Go" }));

      expect(box).toHaveAccessibleDescription(expect.stringContaining(message));
      expect(box).toBeInvalid();
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(screen.getByText("Page 1 of 24")).toBeVisible();
    });

    it("explains a one-page pattern has only page 1", async () => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 1;
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");
      await user.click(screen.getByRole("button", { name: "More" }));

      await user.type(screen.getByLabelText("Go to page"), "2{Enter}");

      expect(screen.getByLabelText("Go to page")).toHaveAccessibleDescription(
        expect.stringContaining("This pattern has only 1 page."),
      );
    });

    it("clears the message once she enters a valid page", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");
      await user.click(screen.getByRole("button", { name: "More" }));
      const box = screen.getByLabelText("Go to page");

      await user.type(box, "9{Enter}");
      expect(box).toBeInvalid();

      await user.clear(box);
      await user.type(box, "2{Enter}");

      expect(box).toBeValid();
      expect(box).not.toHaveAccessibleDescription();
      expect(screen.getByText("Page 2 of 3")).toBeVisible();
    });
  });
});
