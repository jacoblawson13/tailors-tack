import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

async function openLibrary(count = 3) {
  const owner = seedUser();
  seedPatterns(count, owner.id);
  renderRoute("/patterns");
  const user = userEvent.setup();
  await screen.findByRole("link", { name: "Pattern 1" });
  return { owner, user };
}

const bar = () => screen.getByRole("region", { name: "Selected files" });
const filedIn = (projectId: number) =>
  fake.filed
    .filter((f) => f.project_id === projectId)
    .map((f) => f.pattern_id)
    .sort();

describe("Selecting several files in My library", () => {
  it("has no Delete button on the card; Delete is in the ⋯ menu", async () => {
    await openLibrary(1);
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
    // New project lives in the selection bar, not in the page header.
    expect(screen.queryByRole("link", { name: "New project" })).not.toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: "Select Pattern 1" });
    expect(box).not.toBeChecked();
    // The checkbox sits on the right, just before the ⋯ button.
    const more = screen.getByRole("button", { name: "More for Pattern 1" });
    expect(box.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const title = screen.getByRole("link", { name: "Pattern 1" });
    expect(title.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the bulk actions only once a file is ticked, with how many", async () => {
    const { user } = await openLibrary();
    expect(within(bar()).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 3" }));

    expect(within(bar()).getByText("2 files selected")).toBeVisible();
    expect(within(bar()).getByRole("button", { name: "Add to project" })).toBeVisible();
    expect(within(bar()).getByRole("button", { name: "New project" })).toBeVisible();
    await user.click(within(bar()).getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("checkbox", { name: "Select Pattern 1" })).not.toBeChecked();
  });

  it("selects and unselects every file on the page", async () => {
    const { user } = await openLibrary();
    const all = within(bar()).getByRole("checkbox", { name: "Select all on this page" });
    await user.click(all);
    expect(within(bar()).getByText("3 files selected")).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Select Pattern 2" })).toBeChecked();
    await user.click(all);
    expect(screen.getByRole("checkbox", { name: "Select Pattern 2" })).not.toBeChecked();
  });

  it("adds the ticked files to a project, leaving one already there as it was", async () => {
    const { owner, user } = await openLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const [one, two] = fake.patterns;
    if (!one || !two) throw new Error("No patterns");
    seedFiled(sewing.id, one.id, "12");

    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 2" }));
    await user.click(within(bar()).getByRole("button", { name: "Add to project" }));
    const dialog = await screen.findByRole("dialog", { name: "Add 2 files to projects" });
    await user.click(await within(dialog).findByRole("checkbox", { name: "Sewing" }));
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await screen.findByText(/Added 2 files to “Sewing”\./)).toBeVisible();
    expect(filedIn(sewing.id)).toEqual([one.id, two.id]);
    expect(fake.filed.find((f) => f.pattern_id === one.id)?.size).toBe("12");
    expect(screen.getByRole("checkbox", { name: "Select Pattern 1" })).not.toBeChecked();
  });

  it("offers only top-level projects, never a folder inside one", async () => {
    const { owner, user } = await openLibrary();
    const fall = seedOwnProject(owner.id, { name: "Fall 2026" });
    const inner = seedOwnProject(owner.id, { name: "Test", parent_id: fall.id });
    seedOwnProject(owner.id, { name: "test2", parent_id: inner.id });
    seedOwnProject(owner.id, { name: "Winter" });

    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(within(bar()).getByRole("button", { name: "Add to project" }));
    const dialog = await screen.findByRole("dialog", { name: "Add 1 file to projects" });

    await within(dialog).findByRole("checkbox", { name: "Fall 2026" });
    expect(
      within(dialog)
        .getAllByRole("checkbox")
        .map((box) => box.closest("label")?.textContent),
    ).toEqual(["Fall 2026", "Winter"]);
  });

  it("starts a new project with the ticked files", async () => {
    const { user } = await openLibrary();
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 2" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 3" }));
    await user.click(within(bar()).getByRole("button", { name: "New project" }));
    const dialog = await screen.findByRole("dialog", { name: "New project with 2 files" });
    await user.type(within(dialog).getByLabelText("Project name"), "Holiday dress");
    await user.click(within(dialog).getByRole("button", { name: /Create|Save|Start/ }));

    expect(await screen.findByText(/Added 2 files to “Holiday dress”\./)).toBeVisible();
    const project = fake.ownProjects.find((p) => p.name === "Holiday dress");
    if (!project) throw new Error("No project");
    const [, two, three] = fake.patterns;
    expect(filedIn(project.id)).toEqual([two?.id, three?.id]);
  });

  it("asks first, then moves every ticked file to Recently Deleted", async () => {
    const { user } = await openLibrary();
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 2" }));
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    const question = screen.getByRole("group", {
      name: "Move 2 files to Recently Deleted? Their clips go with them. You can restore them for 30 days.",
    });
    await user.click(within(question).getByRole("button", { name: "Delete 2 files" }));

    expect(await screen.findByText(/Moved 2 files to/)).toBeVisible();
    expect(fake.patterns.filter((p) => p.deleted_at).map((p) => p.title)).toEqual([
      "Pattern 1",
      "Pattern 2",
    ]);
    expect(await screen.findByText("1 file in your collection")).toBeVisible();
  });

  it("keeps a file that failed to delete ticked, and says why", async () => {
    const { user } = await openLibrary();
    const second = fake.patterns[1];
    if (!second) throw new Error("No pattern");
    server.use(
      http.delete(`*/api/v1/patterns/${String(second.id)}`, () =>
        error(500, "internal_error", "Something went wrong."),
      ),
    );
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 2" }));
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete 2 files" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Some files weren’t deleted: “Pattern 2” (Something went wrong.).",
    );
    expect(within(bar()).getByText("1 file selected")).toBeVisible();
    expect(fake.patterns[0]?.deleted_at).not.toBeNull();
    expect(second.deleted_at).toBeNull();
  });
});
