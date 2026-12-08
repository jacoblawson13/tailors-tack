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

/** The "Project" dropdown and the option it has chosen. */
const dropdown = (bar: HTMLElement) =>
  within(bar).getByRole("combobox", { name: "Choose project" });
const chosen = (bar: HTMLElement) => {
  const select = within(bar).getByRole<HTMLSelectElement>("combobox", { name: "Choose project" });
  return select.selectedOptions[0]?.textContent;
};

describe("Project dropdown with sizes, under the file's title (Sprint 4 item 5, Sprint 5 dropdown)", () => {
  it("sits under the title and designer, above the reader toolbar", async () => {
    seedFiledPattern();
    const bar = await openTabs();

    const heading = screen.getByRole("heading", { level: 1, name: "Pattern 1" });
    // The heading shares a row with its download circle; the dropdown is in the same title block.
    expect(heading.parentElement?.parentElement).toContainElement(bar);
    const controls = screen.getByRole("toolbar", { name: "Reader controls" });
    expect(bar.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(controls.parentElement).not.toContainElement(bar);
  });

  it("lists every project with its own size in one dropdown, with + Add to project beside it", async () => {
    seedFiledPattern({ more: true });
    const bar = await openTabs();

    const options = within(dropdown(bar)).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Linen dress · 12",
      "Winter coat · 16",
      "Toile · no size",
    ]);
    // No tabs remain to grow wide with many projects.
    expect(within(bar).queryByRole("tab")).not.toBeInTheDocument();
    // The first project is chosen when the link names none.
    expect(chosen(bar)).toBe("Linen dress · 12");
    expect(within(bar).getByRole("group", { name: "Linen dress, size 12" })).toBeVisible();
    expect(within(bar).getByRole("textbox", { name: "Size for Linen dress" })).toHaveValue("12");
    expect(within(bar).getByRole("button", { name: "+ Add to project" })).toBeVisible();
  });

  it("switches project from the dropdown: the size box and the notes follow", async () => {
    const { winter } = seedFiledPattern({ more: true });
    if (!winter) throw new Error("Seed missing Winter coat.");
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.selectOptions(dropdown(bar), String(winter.id));

    expect(chosen(bar)).toBe("Winter coat · 16");
    expect(within(bar).getByRole("textbox", { name: "Size for Winter coat" })).toHaveValue("16");
    expect(
      await screen.findByRole("complementary", { name: "Winter coat notes, page 1" }),
    ).toBeVisible();
  });

  it("opens on the project named in the link, as from a project folder", async () => {
    const { toile } = seedFiledPattern({ more: true });
    if (!toile) throw new Error("Seed missing Toile.");
    const bar = await openTabs(`/patterns/${String(PATTERN)}?project=${String(toile.id)}`);

    expect(chosen(bar)).toBe("Toile · no size");
    expect(within(bar).getByRole("textbox", { name: "Size for Toile" })).toHaveValue("");
  });

  it("saves a new size for the selected project only, names it, and updates its option", async () => {
    const { linen, winter } = seedFiledPattern({ more: true });
    if (!winter) throw new Error("Seed missing Winter coat.");
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.selectOptions(dropdown(bar), String(winter.id));
    const size = within(bar).getByRole("textbox", { name: "Size for Winter coat" });
    await user.clear(size);
    await user.type(size, "14 graded to 16");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Saved size 14 graded to 16 for “Winter coat”.",
    );
    expect(savedSize(winter.id)).toBe("14 graded to 16");
    expect(savedSize(linen.id)).toBe("12");
    await waitFor(() => {
      expect(chosen(bar)).toBe("Winter coat · 14 graded to 16");
    });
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
    await waitFor(() => {
      expect(chosen(bar)).toBe("Linen dress · no size");
    });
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

  it("adds the file to another project from + Add to project, and it joins the dropdown", async () => {
    const { owner } = seedFiledPattern();
    seedOwnProject(owner.id, { name: "Winter coat" });
    const user = userEvent.setup();
    const bar = await openTabs();

    await user.click(within(bar).getByRole("button", { name: "+ Add to project" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: /Winter coat/ }));
    await user.click(within(dialog).getByRole("button", { name: /^Save/ }));

    expect(
      await within(dropdown(bar)).findByRole("option", { name: "Winter coat · no size" }),
    ).toBeInTheDocument();
  });

  it("explains what to do when the file is in no project, and offers + Add to project", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const bar = await openTabs();

    expect(
      within(bar).getByText("Add this file to a project to record the size you are cutting."),
    ).toBeVisible();
    expect(within(bar).getByRole("button", { name: "+ Add to project" })).toBeVisible();
    expect(within(bar).queryByRole("combobox", { name: "Choose project" })).not.toBeInTheDocument();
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

  it("keeps the dropdown and shows the size read-only, saying why it can't be changed", async () => {
    seedFiledPattern();
    const bar = await openTabs();
    await within(bar).findByRole("textbox", { name: "Size for Linen dress" });

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(chosen(bar)).toBe("Linen dress · 12");
    expect(within(bar).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "+ Add to project" })).not.toBeInTheDocument();
    expect(within(bar).getByText(/connect to the internet to change it/)).toBeVisible();
  });
});
