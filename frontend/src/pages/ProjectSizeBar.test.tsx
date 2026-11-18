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

/** Her file, filed in "Linen dress" at size 12 and, optionally, "Winter coat" at 16. */
function seedFiledPattern({ second = false } = {}) {
  const owner = seedUser();
  seedPatterns(1, owner.id);
  const linen = seedOwnProject(owner.id, { name: "Linen dress" });
  seedFiled(linen.id, PATTERN, "12");
  const winter = second ? seedOwnProject(owner.id, { name: "Winter coat" }) : null;
  if (winter) seedFiled(winter.id, PATTERN, "16");
  return { linen, winter };
}

async function openBar(path = `/patterns/${String(PATTERN)}`) {
  renderRoute(path);
  return screen.findByRole("region", { name: "Project and size" });
}

const savedSize = (projectId: number) =>
  fake.filed.find((f) => f.project_id === projectId && f.pattern_id === PATTERN)?.size;

describe("Project and size under the file's title (Sprint 4 item 5)", () => {
  it("sits top left under the title and designer, above the reader toolbar", async () => {
    seedFiledPattern();
    const bar = await openBar();

    const heading = screen.getByRole("heading", { level: 1, name: "Pattern 1" });
    expect(heading.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // In the title block, not inside the reader toolbar.
    expect(heading.parentElement).toContainElement(bar);
    const controls = screen.getByRole("toolbar", { name: "Reader controls" });
    expect(controls.parentElement).not.toContainElement(bar);
    // One project: nothing to choose, so its name is shown instead of a picker.
    expect(within(bar).queryByRole("combobox", { name: "Project" })).not.toBeInTheDocument();
    expect(within(bar).getByText("Linen dress")).toBeVisible();
    expect(await within(bar).findByRole("textbox", { name: "Size" })).toHaveValue("12");
  });

  it("saves a new size in place and says so", async () => {
    const { linen } = seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openBar();

    const size = within(bar).getByRole("textbox", { name: "Size" });
    await user.clear(size);
    await user.type(size, "14 graded to 16");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Saved size 14 graded to 16 for “Linen dress”.",
    );
    expect(savedSize(linen.id)).toBe("14 graded to 16");
    // The Projects section further down shows the same, saved value.
    const projects = screen.getByRole("region", { name: "Projects" });
    await waitFor(() => {
      expect(within(projects).getByText("14 graded to 16")).toBeInTheDocument();
    });
  });

  it("saves when she presses Enter, and clears the size when the box is emptied", async () => {
    const { linen } = seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openBar();

    await user.clear(within(bar).getByRole("textbox", { name: "Size" }));
    await user.keyboard("{Enter}");

    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Cleared the size for “Linen dress”.",
    );
    expect(savedSize(linen.id)).toBe(null);
  });

  it("offers Save only once the size has changed", async () => {
    seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openBar();
    const save = within(bar).getByRole("button", { name: "Save size" });

    expect(save).toBeDisabled();
    await user.type(within(bar).getByRole("textbox", { name: "Size" }), "A");
    expect(save).toBeEnabled();
  });

  it("refuses a size over 100 characters and ties the message to the box", async () => {
    const { linen } = seedFiledPattern();
    const user = userEvent.setup();
    const bar = await openBar();

    const size = within(bar).getByRole("textbox", { name: "Size" });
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
    const bar = await openBar();

    const size = within(bar).getByRole("textbox", { name: "Size" });
    await user.clear(size);
    await user.type(size, "14");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));

    expect(await within(bar).findByRole("alert")).toHaveTextContent(
      "The size wasn’t saved. That project was deleted in another tab.",
    );
    expect(size).toHaveValue("14");
    expect(size).toHaveAccessibleDescription(expect.stringContaining("That project was deleted"));
  });

  it("switches project from the picker, showing that project's size and notes", async () => {
    const { winter } = seedFiledPattern({ second: true });
    const user = userEvent.setup();
    const bar = await openBar();
    if (!winter) throw new Error("Seed missing the second project.");

    const picker = within(bar).getByRole("combobox", { name: "Project" });
    expect(picker).toHaveDisplayValue("Linen dress");
    expect(within(bar).getByRole("textbox", { name: "Size" })).toHaveValue("12");

    await user.selectOptions(picker, "Winter coat");

    expect(within(bar).getByRole("textbox", { name: "Size" })).toHaveValue("16");
    expect(
      await screen.findByRole("complementary", { name: "Winter coat notes, page 1" }),
    ).toBeVisible();

    await user.clear(within(bar).getByRole("textbox", { name: "Size" }));
    await user.type(within(bar).getByRole("textbox", { name: "Size" }), "18");
    await user.click(within(bar).getByRole("button", { name: "Save size" }));
    expect(await within(bar).findByRole("status")).toHaveTextContent(
      "Saved size 18 for “Winter coat”.",
    );
    expect(savedSize(winter.id)).toBe("18");
  });

  it("explains what to do when the file is in no project", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute(`/patterns/${String(PATTERN)}`);

    expect(
      await screen.findByText("Add this file to a project to record the size you are cutting."),
    ).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Size" })).not.toBeInTheDocument();
  });
});

describe("Size while offline", () => {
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

  it("shows the size read-only and says why it can't be changed", async () => {
    seedFiledPattern();
    const bar = await openBar();
    await within(bar).findByRole("textbox", { name: "Size" });

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(within(bar).queryByRole("textbox", { name: "Size" })).not.toBeInTheDocument();
    expect(within(bar).getByText(/connect to the internet to change it/)).toBeVisible();
    expect(within(bar).getByText("12")).toBeVisible();
  });
});
