import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

const PROJECTS_URL = "*/api/v1/projects";

const folderGrid = () => screen.getByRole("list", { name: "Folders" });
const patternGrid = () => screen.getByRole("list", { name: "Files" });

/** A stand-in for the browser's drag data, which jsdom does not provide. */
function dragData() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
    get types() {
      return [...data.keys()];
    },
    effectAllowed: "",
    dropEffect: "",
  };
}

function drag(from: HTMLElement, to: HTMLElement) {
  const dataTransfer = dragData();
  fireEvent.dragStart(from, { dataTransfer });
  fireEvent.dragOver(to, { dataTransfer });
  fireEvent.drop(to, { dataTransfer });
}

/** Two patterns: "Pattern 1" and "Pattern 2". */
function seedLibrary() {
  const owner = seedUser();
  seedPatterns(2, owner.id);
  const [one, two] = fake.patterns;
  if (!one || !two) throw new Error("Missing seeded patterns");
  return { owner, one, two };
}

describe("The Projects page", () => {
  it("uses a clear editorial header without hiding project actions", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    expect(await screen.findByRole("heading", { name: "Projects" })).toHaveClass("text-3xl");
    expect(screen.getByRole("button", { name: "New project" })).toBeVisible();
  });

  it("uses a narrow navigation tree and compact folder grid", async () => {
    const owner = seedUser();
    const project = seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    expect(await screen.findByRole("navigation", { name: "Project folders" })).toHaveClass(
      "w-44",
      "xl:w-48",
    );
    const folders = await screen.findByRole("list", { name: "Folders" });
    expect(folders).toHaveClass("grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]");
    expect(within(folders).getByRole("link", { name: /Sewing/ })).toHaveAttribute(
      "href",
      `/projects/${String(project.id)}`,
    );
  });
  it("says it is loading until the projects arrive", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Arrived" });
    server.use(
      http.get(PROJECTS_URL, async () => {
        await delay(50);
        return undefined; // Fall through to the normal handler.
      }),
    );
    renderRoute("/projects");

    expect(await screen.findByText("Loading your projects…")).toBeVisible();
    expect(
      await within(await screen.findByRole("list", { name: "Folders" })).findByRole("link", {
        name: /Arrived/,
      }),
    ).toBeVisible();
  });

  it("shows an empty state that points at New project", async () => {
    seedUser();
    renderRoute("/projects");

    expect(await screen.findByRole("heading", { name: "No projects yet" })).toBeVisible();
    expect(screen.getByRole("button", { name: "New project" })).toBeVisible();
  });

  it("offers a working retry when the projects fail to load", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Back again" });
    let failed = false;
    server.use(
      http.get(PROJECTS_URL, ({ request }) => {
        // Only the folders on the page, once; not the folder tree beside them.
        if (failed || new URL(request.url).searchParams.get("top_level") !== "true") return;
        failed = true;
        return error(500, "server_error", "Something broke.");
      }),
    );
    renderRoute("/projects");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load your projects.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("list", { name: "Folders" })).toHaveTextContent("Back again");
  });

  it("shows only top-level projects as folders, each saying what is inside", async () => {
    const { owner, one, two } = seedLibrary();
    const outfit = seedOwnProject(owner.id, { name: "Summer outfit" });
    seedOwnProject(owner.id, { name: "Tops", parent_id: outfit.id });
    seedFiled(outfit.id, one.id, "12");
    seedFiled(outfit.id, two.id);
    seedOwnProject(owner.id, { name: "Coats" });
    renderRoute("/projects");

    const folders = await screen.findByRole("list", { name: "Folders" });
    const tiles = within(folders).getAllByRole("link");
    expect(tiles.map((t) => t.textContent)).toEqual([
      "Coats0 patterns",
      "Summer outfit2 patterns · 1 folder",
    ]);
    expect(tiles[1]).toHaveAttribute("href", `/projects/${String(outfit.id)}`);
  });

  it("uses the global Library link instead of a duplicate View all files action", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    const user = userEvent.setup();

    const projectSidebar = await screen.findByRole("navigation", { name: "Project folders" });
    await within(projectSidebar).findByRole("link", { name: "Sewing" });
    expect(
      within(projectSidebar)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Projects", "Sewing"]);
    expect(screen.queryByRole("link", { name: "View all files" })).not.toBeInTheDocument();
    await user.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", {
        name: "Library",
      }),
    );
    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
  });

  it("takes an old All patterns link to My patterns", async () => {
    seedUser();
    renderRoute("/projects/all");

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
  });
});

describe("Starting a project", () => {
  it("saves a project at the top level and shows it as a folder", async () => {
    seedUser();
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New project" }));
    const form = screen.getByRole("form", { name: "New project" });
    await user.type(within(form).getByLabelText("Project name"), "Wool coat");
    await user.click(within(form).getByRole("button", { name: "Save project" }));

    expect(await screen.findByText("Project “Wool coat” saved.")).toHaveFocus();
    expect(await screen.findByRole("list", { name: "Folders" })).toHaveTextContent("Wool coat");
    expect(screen.queryByRole("form", { name: "New project" })).not.toBeInTheDocument();
    expect(fake.ownProjects.map((p) => [p.name, p.parent_id])).toEqual([["Wool coat", null]]);
  });

  it("ties a missing name's error to the name box", async () => {
    seedUser();
    renderRoute("/projects?new=1");
    const user = userEvent.setup();

    const form = await screen.findByRole("form", { name: "New project" });
    await user.click(within(form).getByRole("button", { name: "Save project" }));

    const name = within(form).getByLabelText("Project name");
    expect(name).toHaveAccessibleDescription(/Enter a name for this project\./);
    expect(name).toHaveFocus();
    expect(fake.ownProjects).toEqual([]);
  });

  it("creates projects without the retired project-wide Fabric field", async () => {
    seedUser();
    renderRoute("/projects?new=1");
    const form = await screen.findByRole("form", { name: "New project" });
    expect(within(form).queryByLabelText(/^Fabric description/)).not.toBeInTheDocument();
  });

  it("keeps the form and says why when saving fails", async () => {
    seedUser();
    server.use(
      http.post(PROJECTS_URL, () =>
        HttpResponse.json({ code: "server_error", detail: "Try later." }, { status: 500 }),
      ),
    );
    renderRoute("/projects?new=1");
    const user = userEvent.setup();

    const form = await screen.findByRole("form", { name: "New project" });
    await user.type(within(form).getByLabelText("Project name"), "Coat");
    await user.click(within(form).getByRole("button", { name: "Save project" }));

    expect(await within(form).findByRole("alert")).toHaveTextContent("The project wasn’t saved.");
  });

  it("puts focus back on New project after Cancel", async () => {
    seedUser();
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New project" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("button", { name: "New project" })).toHaveFocus();
  });
});

describe("Inside a project", () => {
  it("says it is loading, then shows the breadcrumb, folders and pattern materials", async () => {
    const { owner, one } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const dresses = seedOwnProject(owner.id, {
      name: "Dresses",
      parent_id: sewing.id,
    });
    seedOwnProject(owner.id, { name: "Summer", parent_id: dresses.id });
    seedFiled(dresses.id, one.id, "12");
    server.use(
      http.get(`${PROJECTS_URL}/:id`, async () => {
        await delay(50);
        return undefined;
      }),
    );
    renderRoute(`/projects/${String(dresses.id)}`);

    expect(await screen.findByText("Loading this project…")).toBeVisible();
    expect(await screen.findByRole("heading", { level: 1, name: "Dresses" })).toBeVisible();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(crumbs)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Projects", "Sewing"]);
    expect(within(crumbs).getByText("Dresses")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("Fabric:")).not.toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Folders" })).toHaveTextContent("Summer");
    const patterns = patternGrid();
    // Opened from the folder, the pattern shows this project's notes beside the PDF.
    expect(within(patterns).getByRole("link", { name: /Pattern 1/ })).toHaveAttribute(
      "href",
      `/patterns/${String(one.id)}?project=${String(dresses.id)}`,
    );
    expect(within(patterns).getByText("Size 12")).toBeVisible();
  });

  it("says when a project is empty", async () => {
    const owner = seedUser();
    const empty = seedOwnProject(owner.id, { name: "Empty" });
    renderRoute(`/projects/${String(empty.id)}`);

    expect(await screen.findByRole("heading", { name: "This project is empty" })).toBeVisible();
  });

  it("says a missing project was not found", async () => {
    seedUser();
    renderRoute("/projects/999");

    expect(await screen.findByRole("heading", { name: "Project not found" })).toBeVisible();
  });

  it("offers a working retry when what is inside fails to load", async () => {
    const { owner, one } = seedLibrary();
    const project = seedOwnProject(owner.id, { name: "Sewing" });
    seedFiled(project.id, one.id);
    server.use(
      http.get(`${PROJECTS_URL}/:id/patterns`, () => error(500, "server_error", "Broke."), {
        once: true,
      }),
    );
    renderRoute(`/projects/${String(project.id)}`);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load what’s in this project. Broke.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("list", { name: "Files" })).toHaveTextContent("Pattern 1");
  });

  it("starts a folder inside this one", async () => {
    const owner = seedUser();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute(`/projects/${String(sewing.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New folder" }));
    const form = screen.getByRole("form", { name: "New folder in Sewing" });
    expect(within(form).queryByLabelText("Project name")).not.toBeInTheDocument();
    await user.type(within(form).getByLabelText("Folder name"), "Dresses");
    await user.click(within(form).getByRole("button", { name: "Save folder" }));

    expect(await screen.findByText("Folder “Dresses” saved in “Sewing”.")).toHaveFocus();
    expect(await screen.findByRole("list", { name: "Folders" })).toHaveTextContent("Dresses");
    expect(fake.ownProjects.find((p) => p.name === "Dresses")?.parent_id).toBe(sewing.id);
  });

  it("adds patterns chosen from the library, at the size given", async () => {
    const { owner, one, two } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    seedFiled(sewing.id, one.id);
    renderRoute(`/projects/${String(sewing.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Add from library" }));
    const dialog = screen.getByRole("dialog", { name: "Add from library to “Sewing”" });
    expect(await within(dialog).findByRole("checkbox", { name: /Pattern 1/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("checkbox", { name: "Pattern 2" }));
    await user.type(within(dialog).getByLabelText("Size you are cutting"), "14");
    await user.click(within(dialog).getByRole("button", { name: "Add 1 file" }));

    expect(await screen.findByText("Added 1 file to “Sewing”.")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fake.filed.find((f) => f.pattern_id === two.id)).toMatchObject({
      project_id: sewing.id,
      size: "14",
    });
  });

  it("ties a too-long size to its box in Add patterns", async () => {
    const { owner } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute(`/projects/${String(sewing.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Add from library" }));
    const dialog = screen.getByRole("dialog");
    await user.click(await within(dialog).findByRole("checkbox", { name: "Pattern 1" }));
    await user.click(within(dialog).getByLabelText("Size you are cutting"));
    await user.paste("x".repeat(101));
    await user.click(within(dialog).getByRole("button", { name: "Add 1 file" }));

    expect(within(dialog).getByLabelText("Size you are cutting")).toHaveAccessibleDescription(
      /Sizes must be 100 characters or fewer\./,
    );
    expect(fake.filed).toEqual([]);
  });
});

describe("Menus on folders and patterns", () => {
  it("asks about drawings when Print is chosen from a pattern's menu in a project", async () => {
    const { owner, one } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    seedFiled(sewing.id, one.id, "12");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderRoute(`/projects/${String(sewing.id)}`);
    const user = userEvent.setup();

    const tile = (await screen.findByRole("link", { name: /Pattern 1/ })).closest("li");
    if (!tile) throw new Error("No tile");
    fireEvent.contextMenu(tile, { clientX: 20, clientY: 20 });
    await user.click(screen.getByRole("menuitem", { name: "Print" }));
    const dialog = screen.getByRole("dialog", { name: "Print “Pattern 1”" });
    await user.click(within(dialog).getByRole("button", { name: "Print without drawings" }));

    expect(open).toHaveBeenCalledWith(
      `/api/v1/patterns/${String(one.id)}/file`,
      "_blank",
      "noopener",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    open.mockRestore();
  });

  it("opens a pattern's menu with a right-click, and Remove takes it out of the project only", async () => {
    const { owner, one } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const filing = seedFiled(sewing.id, one.id, "12");
    filing.material_notes = "3 yards of linen";
    filing.materials = [{ id: 10001, position: 0, name: "Linen", quantity: "3", unit: "yards" }];
    renderRoute(`/projects/${String(sewing.id)}`);
    const user = userEvent.setup();

    const tile = (await screen.findByRole("link", { name: /Pattern 1/ })).closest("li");
    if (!tile) throw new Error("No tile");
    fireEvent.contextMenu(tile, { clientX: 20, clientY: 20 });
    const menu = screen.getByRole("menu", { name: "Pattern 1" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual([
      "Open",
      "Print",
      "Add to projects…",
      "Change size…",
      "Move to…",
      "Remove from this project",
    ]);
    await user.click(within(menu).getByRole("menuitem", { name: "Remove from this project" }));

    expect(
      await screen.findByText("Took “Pattern 1” out of “Sewing”. It’s still in your library."),
    ).toBeVisible();
    expect(fake.filed).toEqual([
      expect.objectContaining({
        project_id: sewing.id,
        pattern_id: one.id,
        active: false,
        size: "12",
        material_notes: "3 yards of linen",
        materials: [
          expect.objectContaining({ name: "Linen", quantity: "3", unit: "yards", position: 0 }),
        ],
      }),
    ]);
    await waitFor(() => {
      expect(screen.queryByRole("list", { name: "Files" })).not.toBeInTheDocument();
    });
    expect(fake.patterns.map((p) => p.deleted_at)).toEqual([null, null]);
  });

  it("works from the keyboard: ⋯ opens it, arrows move, Escape closes back on ⋯", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    const user = userEvent.setup();

    const more = await within(await screen.findByRole("list", { name: "Folders" })).findByRole(
      "button",
      { name: "More for Sewing" },
    );
    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(items[items.length - 1]).toHaveFocus();
    await user.keyboard("{Home}");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{End}");
    expect(items[items.length - 1]).toHaveFocus();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });

  it("keeps a folder's Delete menu outside its hover-transformed tile", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    const user = userEvent.setup();

    const trigger = await within(await screen.findByRole("list", { name: "Folders" })).findByRole(
      "button",
      { name: "More for Sewing" },
    );
    const tile = trigger.closest("li");
    expect(tile).not.toBeNull();
    expect(tile).toHaveClass("hover:-translate-y-0.5");

    await user.click(trigger);
    const menu = screen.getByRole("menu", { name: "Sewing" });
    // A fixed child of a transformed tile jumps as the pointer enters/leaves.
    // A body portal keeps the menu anchored to viewport coordinates.
    expect(menu.parentElement).toBe(document.body);
    expect(tile).not.toContainElement(menu);

    await user.click(within(menu).getByRole("menuitem", { name: "Delete…" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Sewing”?" });
    expect(dialog).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(fake.ownProjects[0]?.deleted_at).toBeNull();
  });

  it("renames a folder from its menu", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    const dialog = screen.getByRole("dialog", { name: "Rename “Sewing”" });
    const name = within(dialog).getByLabelText("Project name");
    await user.clear(name);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(name).toHaveAccessibleDescription(/Enter a name for this project\./);

    await user.type(name, "Summer sewing");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved “Summer sewing”.")).toBeVisible();
    expect(fake.ownProjects.map((p) => p.name)).toEqual(["Summer sewing"]);
  });

  it("moves a folder into another with Move to…, never offering itself or a folder within it", async () => {
    const owner = seedUser();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    seedOwnProject(owner.id, { name: "Dresses", parent_id: sewing.id });
    const coats = seedOwnProject(owner.id, { name: "Coats" });
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move “Sewing”" });
    const options = await within(dialog).findAllByRole("radio");
    expect(options.map((o) => o.closest("label")?.textContent)).toEqual([
      "Projects (top level)",
      "Coats",
    ]);
    await user.click(within(dialog).getByRole("radio", { name: "Coats" }));
    await user.click(within(dialog).getByRole("button", { name: "Move here" }));

    expect(await screen.findByText("Moved “Sewing” to “Coats”.")).toBeVisible();
    expect(fake.ownProjects.find((p) => p.id === sewing.id)?.parent_id).toBe(coats.id);
  });

  it("explains a move the server refused (409)", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    seedOwnProject(owner.id, { name: "Coats" });
    server.use(
      http.post(`${PROJECTS_URL}/:id/move`, () =>
        error(409, "project_move_cycle", "A folder cannot go inside itself."),
      ),
    );
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to…" }));
    await user.click(await screen.findByRole("radio", { name: "Coats" }));
    await user.click(screen.getByRole("button", { name: "Move here" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "“Sewing” wasn’t moved. A folder cannot go inside itself.",
    );
  });

  it("moves a file only to a top-level project, never a folder inside one", async () => {
    const { owner, one } = seedLibrary();
    const summer = seedOwnProject(owner.id, { name: "Summer" });
    seedOwnProject(owner.id, { name: "Dresses", parent_id: summer.id });
    seedOwnProject(owner.id, { name: "Winter" });
    seedFiled(summer.id, one.id, "12");
    renderRoute(`/projects/${String(summer.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move “Pattern 1”" });

    expect(await within(dialog).findByRole("radio", { name: "Winter" })).toBeVisible();
    expect(within(dialog).queryByRole("radio", { name: /Dresses/ })).not.toBeInTheDocument();
  });

  it("moves a pattern to another project with Move to…, keeping its size", async () => {
    const { owner, one } = seedLibrary();
    const summer = seedOwnProject(owner.id, { name: "Summer" });
    const winter = seedOwnProject(owner.id, { name: "Winter" });
    seedFiled(summer.id, one.id, "12");
    renderRoute(`/projects/${String(summer.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move “Pattern 1”" });
    expect(await within(dialog).findAllByRole("radio")).toHaveLength(1);
    await user.click(within(dialog).getByRole("radio", { name: "Winter" }));
    await user.click(within(dialog).getByRole("button", { name: "Move here" }));

    expect(await screen.findByText("Moved “Pattern 1” to “Winter”.")).toBeVisible();
    expect(
      fake.filed.filter((f) => f.active).map((f) => [f.project_id, f.pattern_id, f.size]),
    ).toEqual([[winter.id, one.id, "12"]]);
  });
});

describe("Dragging onto folders", () => {
  it("moves a pattern dragged from one folder onto another", async () => {
    const { owner, one } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const dresses = seedOwnProject(owner.id, { name: "Dresses", parent_id: sewing.id });
    seedFiled(sewing.id, one.id);
    renderRoute(`/projects/${String(sewing.id)}`);

    const pattern = (await screen.findByRole("link", { name: /Pattern 1/ })).closest("li");
    const folder = within(folderGrid())
      .getByRole("link", { name: /Dresses/ })
      .closest("li");
    if (!pattern || !folder) throw new Error("Missing tiles");
    drag(pattern, folder);

    expect(await screen.findByText("Moved “Pattern 1” to “Dresses”.")).toBeVisible();
    expect(fake.filed.filter((f) => f.active).map((f) => f.project_id)).toEqual([dresses.id]);
  });

  it("puts a folder dragged onto another folder inside it", async () => {
    const owner = seedUser();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const coats = seedOwnProject(owner.id, { name: "Coats" });
    renderRoute("/projects");

    const grid = await screen.findByRole("list", { name: "Folders" });
    const from = (await within(grid).findByRole("link", { name: /Coats/ })).closest("li");
    const to = within(grid)
      .getByRole("link", { name: /Sewing/ })
      .closest("li");
    if (!from || !to) throw new Error("Missing tiles");
    drag(from, to);

    expect(await screen.findByText("Moved “Coats” to “Sewing”.")).toBeVisible();
    expect(fake.ownProjects.find((p) => p.id === coats.id)?.parent_id).toBe(sewing.id);
  });

  it("ignores a drag that is not a pattern or folder, such as a link from another site", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");

    const grid = await screen.findByRole("list", { name: "Folders" });
    const to = (await within(grid).findByRole("link", { name: /Sewing/ })).closest("li");
    if (!to) throw new Error("Missing tile");
    const dataTransfer = dragData();
    dataTransfer.setData("text/uri-list", "https://example.com");
    fireEvent.dragOver(to, { dataTransfer });
    fireEvent.drop(to, { dataTransfer });

    expect(screen.queryByText(/Moved|Added/)).not.toBeInTheDocument();
    expect(fake.ownProjects.map((p) => p.parent_id)).toEqual([null]);
  });
});

describe("Changing a pattern's size in a folder (product owner feedback)", () => {
  it("adds a size from the pattern's ⋯ menu, and the tile shows it", async () => {
    const { owner, one } = seedLibrary();
    const dresses = seedOwnProject(owner.id, { name: "Dresses" });
    seedFiled(dresses.id, one.id);
    renderRoute(`/projects/${String(dresses.id)}`);
    const user = userEvent.setup();

    expect(await screen.findByText("Size not recorded")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Change size…" }));
    const dialog = screen.getByRole("dialog", { name: "Size of “Pattern 1” in “Dresses”" });
    await user.type(within(dialog).getByLabelText(/^Size you are cutting/), "12 graded to 14");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await screen.findByText("Saved size 12 graded to 14 for “Pattern 1” in “Dresses”."),
    ).toBeVisible();
    expect(await within(patternGrid()).findByText("Size 12 graded to 14")).toBeVisible();
    expect(fake.filed.map((f) => f.size)).toEqual(["12 graded to 14"]);
  });

  it("refuses a size that is too long, tied to the size box", async () => {
    const { owner, one } = seedLibrary();
    const dresses = seedOwnProject(owner.id, { name: "Dresses" });
    seedFiled(dresses.id, one.id, "12");
    renderRoute(`/projects/${String(dresses.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Change size…" }));
    const field = screen.getByLabelText(/^Size you are cutting/);
    expect(field).toHaveValue("12");
    await user.clear(field);
    fireEvent.change(field, { target: { value: "x".repeat(101) } });
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(field).toHaveAccessibleDescription(
      expect.stringContaining("Sizes must be 100 characters or fewer."),
    );
    expect(field).toHaveFocus();
    expect(fake.filed.map((f) => f.size)).toEqual(["12"]);
  });

  it("explains why a size wasn't saved", async () => {
    const { owner, one } = seedLibrary();
    const dresses = seedOwnProject(owner.id, { name: "Dresses" });
    seedFiled(dresses.id, one.id);
    server.use(
      http.patch(`${PROJECTS_URL}/:id/patterns/:patternId`, () =>
        error(404, "pattern_not_in_project", "Pattern 2 is not in project 4."),
      ),
    );
    renderRoute(`/projects/${String(dresses.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Change size…" }));
    await user.type(screen.getByLabelText(/^Size you are cutting/), "12");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The size wasn’t saved. Pattern 2 is not in project 4.",
    );
  });
});

describe("Deleting a folder (backlog item 11)", () => {
  it("keeps every PDF in the library and says so (AT-11.1 to AT-11.3)", async () => {
    const { owner, one, two } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const elsewhere = seedOwnProject(owner.id, { name: "Elsewhere" });
    seedFiled(sewing.id, one.id);
    seedFiled(sewing.id, two.id);
    seedFiled(elsewhere.id, two.id);
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Sewing”?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete project" }));

    expect(
      await screen.findByText(
        "Deleted “Sewing”. “Pattern 1” and “Pattern 2” are still in your library.",
      ),
    ).toBeVisible();
    expect(fake.patterns.map((p) => [p.title, p.deleted_at === null])).toEqual([
      ["Pattern 1", true],
      ["Pattern 2", true],
    ]);
    await waitFor(() => {
      expect(within(folderGrid()).queryByText("Sewing")).not.toBeInTheDocument();
    });
  });

  it("says before deleting that the PDFs stay, and they are in My library afterwards (AT-11.1)", async () => {
    const { owner, one } = seedLibrary();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    seedFiled(sewing.id, one.id);
    const { router } = renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Sewing”?" });
    expect(dialog).toHaveTextContent(
      "The files in it are not deleted: they stay in your library, with their clips, notes and drawings.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete project" }));
    expect(
      await screen.findByText("Deleted “Sewing”. “Pattern 1” is still in your library."),
    ).toBeVisible();

    await router.navigate("/patterns");

    expect(await screen.findByRole("link", { name: /Pattern 1/ })).toBeVisible();
  });

  it("Cancel keeps the folder", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fake.ownProjects[0]?.deleted_at).toBeNull();
  });

  it("explains a delete the server refused, and keeps the window open", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing" });
    server.use(
      http.post(`${PROJECTS_URL}/:id/delete`, () => error(500, "server_error", "Try later.")),
    );
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Sewing" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await user.click(screen.getByRole("button", { name: "Delete project" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent(
      "The project wasn’t deleted. Try later.",
    );
  });

  it("deleting the folder on screen goes up to the folder it was in, with the message", async () => {
    const owner = seedUser();
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    const dresses = seedOwnProject(owner.id, { name: "Dresses", parent_id: sewing.id });
    const { router } = renderRoute(`/projects/${String(dresses.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Dresses" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await user.click(screen.getByRole("button", { name: "Delete project" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Sewing" })).toBeVisible();
    expect(router.state.location.pathname).toBe(`/projects/${String(sewing.id)}`);
    expect(screen.getByText("Deleted “Dresses”.")).toBeVisible();
  });
});

describe("Deleted projects in Recently Deleted", () => {
  it("lists deleted folders and restores one with the folders deleted with it", async () => {
    const owner = seedUser();
    const sewing = seedOwnProject(owner.id, {
      name: "Sewing",
      deleted_at: new Date().toISOString(),
    });
    seedOwnProject(owner.id, {
      name: "Dresses",
      parent_id: sewing.id,
      deleted_at: sewing.deleted_at,
    });
    renderRoute("/patterns/deleted");
    const user = userEvent.setup();

    const list = await screen.findByRole("list", { name: "Deleted projects" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText(/30 days left/)).toBeVisible();
    await user.click(within(list).getByRole("button", { name: "Restore Sewing" }));

    expect(await screen.findByText(/Restored/)).toHaveTextContent(
      "Restored “Sewing” to your projects.",
    );
    expect(fake.ownProjects.map((p) => p.deleted_at)).toEqual([null, null]);
    expect(await screen.findByText("No deleted projects.")).toBeVisible();
  });

  it("explains a restore that failed", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing", deleted_at: new Date().toISOString() });
    server.use(
      http.post(`${PROJECTS_URL}/:id/restore`, () =>
        error(409, "project_not_deleted", "It is already in your projects."),
      ),
    );
    renderRoute("/patterns/deleted");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Restore Sewing" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "“Sewing” wasn’t restored. It is already in your projects.",
    );
  });

  it("offers a working retry when deleted projects fail to load", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Sewing", deleted_at: new Date().toISOString() });
    server.use(http.get(PROJECTS_URL, () => error(500, "server_error", "Broke."), { once: true }));
    renderRoute("/patterns/deleted");

    const alert = await screen.findByText(/We couldn’t load deleted projects/);
    await userEvent.click(
      within(alert.closest("div") as HTMLElement).getByRole("button", { name: "Try again" }),
    );

    expect(await screen.findByRole("button", { name: "Restore Sewing" })).toBeVisible();
  });
});
