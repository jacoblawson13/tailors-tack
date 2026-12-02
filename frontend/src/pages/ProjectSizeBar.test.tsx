import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her file is id 2.
const PATTERN = 2;
const SIZE_URL = "*/api/v1/projects/:id/patterns/:patternId";

/** Her file, filed in "Linen dress" at 12 and, optionally, "Winter coat" at 16 and "Toile" with none. */
function seedFiledPattern({ more = false } = {}) {
  const owner = seedUser();
  seedPatterns(1, owner.id);
  const linen = seedOwnProject(owner.id, { name: "Linen dress" });
  seedFiled(linen.id, PATTERN, "12");
  if (!more) return { owner, linen, winter: null, toile: null };
  const winter = seedOwnProject(owner.id, { name: "Winter coat" });
  seedFiled(winter.id, PATTERN, "16");
  const toile = seedOwnProject(owner.id, { name: "Toile" });
  seedFiled(toile.id, PATTERN, null);
  return { owner, linen, winter, toile };
}

async function openTabs(path = `/patterns/${String(PATTERN)}`) {
  renderRoute(path);
  await screen.findByRole("region", { name: "Projects" });
  await waitFor(() => {
    expect(screen.queryByText("Loading projects…")).not.toBeInTheDocument();
  });
  return screen.getByRole("region", { name: "Projects" });
}

const savedSize = (projectId: number) =>
  fake.filed.find((f) => f.project_id === projectId && f.pattern_id === PATTERN)?.size;

describe("Project tabs with their sizes, under the file's title (Sprint 4 item 5)", () => {
  it("sits under the title and designer, above the reader toolbar", async () => {
    seedFiledPattern();
    const bar = await openTabs();

    const heading = screen.getByRole("heading", { level: 1, name: "Pattern 1" });
    // The heading shares a row with its download circle; the tabs are in the same title block.
    expect(heading.parentElement?.parentElement).toContainElement(bar);
    const controls = screen.getByRole("toolbar", { name: "Reader controls" });
    expect(bar.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(controls.parentElement).not.toContainElement(bar);
  });

  it("shows one tab per project, each with its own size, so all sizes are visible at once", async () => {
    seedFiledPattern({ more: true });
    const bar = await openTabs();

    const tabs = within(bar).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Linen dress · 12",
      "Winter coat · 16",
      "Toile · no size",
    ]);
    // Screen readers hear "Winter coat, size 16" rather than the separator.
    expect(tabs[1]).toHaveAccessibleName("Winter coat, size 16");
    // The first project is selected when the link names none.
    expect(within(bar).getByRole("tab", { name: /Linen dress/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(bar).getByRole("tabpanel")).toHaveAccessibleName(/Linen dress/);
    expect(within(bar).getByRole("textbox", { name: "Size for Linen dress" })).toHaveValue("12");
  });

  it("switches project from its tab: the size box and the notes follow", async () => {
    seedFiledPattern({ more: true });
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.click(within(bar).getByRole("tab", { name: /Winter coat/ }));

    expect(within(bar).getByRole("tab", { name: /Winter coat/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(bar).getByRole("textbox", { name: "Size for Winter coat" })).toHaveValue("16");
    expect(
      await screen.findByRole("complementary", { name: "Winter coat notes, page 1" }),
    ).toBeVisible();
  });

  it("opens on the project named in the link, as from a project folder", async () => {
    const { toile } = seedFiledPattern({ more: true });
    if (!toile) throw new Error("Seed missing Toile.");
    const bar = await openTabs(`/patterns/${String(PATTERN)}?project=${String(toile.id)}`);

    expect(within(bar).getByRole("tab", { name: /Toile/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(bar).getByRole("textbox", { name: "Size for Toile" })).toHaveValue("");
  });

  it("moves between tabs with the arrow keys, Home and End", async () => {
    seedFiledPattern({ more: true });
    const user = userEvent.setup();
    const bar = await openTabs();
    const tab = (name: RegExp) => within(bar).getByRole("tab", { name });

    // Only the selected tab is in the Tab order.
    expect(tab(/Linen dress/)).toHaveAttribute("tabindex", "0");
    expect(tab(/Winter coat/)).toHaveAttribute("tabindex", "-1");
    tab(/Linen dress/).focus();
    await user.keyboard("{ArrowRight}");
    expect(tab(/Winter coat/)).toHaveFocus();
    expect(tab(/Winter coat/)).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(tab(/Toile/)).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(tab(/Linen dress/)).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(tab(/Toile/)).toHaveFocus();
    await user.keyboard("{Home}");
    expect(tab(/Linen dress/)).toHaveFocus();
    expect(within(bar).getByRole("textbox", { name: "Size for Linen dress" })).toBeVisible();
  });

  it("saves a new size for the selected project only, names it, and updates its tab", async () => {
    const { linen, winter } = seedFiledPattern({ more: true });
    if (!winter) throw new Error("Seed missing Winter coat.");
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.click(within(bar).getByRole("tab", { name: /Winter coat/ }));
    const size = within(bar).getByRole("textbox", { name: "Size for Winter coat" });
    await user.clear(size);
    await user.type(size, "14 graded to 16");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Saved size 14 graded to 16 for “Winter coat”.",
    );
    expect(savedSize(winter.id)).toBe("14 graded to 16");
    expect(savedSize(linen.id)).toBe("12");
    expect(
      await within(bar).findByRole("tab", { name: "Winter coat, size 14 graded to 16" }),
    ).toBeVisible();
  });

  it("saves when she presses Enter, and clears the size when the box is emptied", async () => {
    const { linen } = seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.clear(within(bar).getByRole("textbox", { name: "Size for Linen dress" }));
    await user.keyboard("{Enter}");

    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Cleared the size for “Linen dress”.",
    );
    expect(savedSize(linen.id)).toBe(null);
    expect(await within(bar).findByRole("tab", { name: "Linen dress, no size" })).toBeVisible();
  });

  it("offers Save only once the size has changed", async () => {
    seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openTabs();
    const save = within(bar).getByRole("button", { name: "Save size" });

    expect(save).toBeDisabled();
    await user.type(within(bar).getByRole("textbox", { name: "Size for Linen dress" }), "A");
    expect(save).toBeEnabled();
  });

  it("refuses a size over 100 characters and ties the message to the box", async () => {
    const { linen } = seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openTabs();

    const size = within(bar).getByRole("textbox", { name: "Size for Linen dress" });
    await user.clear(size);
    await user.click(size);
    await user.paste("x".repeat(101));
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(size).toHaveAttribute("aria-invalid", "true");
    expect(size).toHaveAccessibleDescription(
      expect.stringContaining("Sizes must be 100 characters or fewer."),
    );
    expect(savedSize(linen.id)).toBe("12");
  });

  it("explains a refused save and keeps what she typed", async () => {
    seedFiledPattern();
    server.use(
      http.patch(SIZE_URL, () =>
        error(409, "project_deleted", "That project was deleted in another tab."),
      ),
    );
    const user = userEvent.setup();
    const bar = await openTabs();

    const size = within(bar).getByRole("textbox", { name: "Size for Linen dress" });
    await user.clear(size);
    await user.type(size, "14");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(await within(bar).findByRole("alert")).toHaveTextContent(
      "The size wasn’t saved. That project was deleted in another tab.",
    );
    expect(size).toHaveValue("14");
    expect(size).toHaveAccessibleDescription(expect.stringContaining("That project was deleted"));
  });

  it("adds the file to another project from + Add to project, and a new tab appears", async () => {
    const { owner } = seedFiledPattern();
    seedOwnProject(owner.id, { name: "Winter coat" });
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.click(within(bar).getByRole("button", { name: "+ Add to project" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: /Winter coat/ }));
    await user.click(within(dialog).getByRole("button", { name: /^Save/ }));

    expect(await within(bar).findByRole("tab", { name: "Winter coat, no size" })).toBeVisible();
  });

  it("explains what to do when the file is in no project, and offers + Add to project", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const bar = await openTabs();

    expect(
      within(bar).getByText("Add this file to a project to record the size you are cutting."),
    ).toBeVisible();
    expect(within(bar).getByRole("button", { name: "+ Add to project" })).toBeVisible();
    expect(within(bar).queryByRole("tab")).not.toBeInTheDocument();
  });
});

describe("Project sizes while offline", () => {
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

  it("keeps the tabs and shows the size read-only, saying why it can't be changed", async () => {
    seedFiledPattern();
    const bar = await openTabs();
    await within(bar).findByRole("textbox", { name: "Size for Linen dress" });

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(within(bar).getByRole("tab", { name: "Linen dress, size 12" })).toBeVisible();
    expect(within(bar).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "+ Add to project" })).not.toBeInTheDocument();
    expect(within(bar).getByText(/connect to the internet to change it/)).toBeVisible();
  });
});
