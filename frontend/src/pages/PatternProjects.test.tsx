import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { delay, http } from "msw";

import {
  error,
  fake,
  seedFiled,
  seedNote,
  seedOwnProject,
  seedPatterns,
  seedProject,
  seedUser,
} from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;
const PROJECTS_URL = "*/api/v1/patterns/:id/projects";

function seedOwnPattern(): void {
  const owner = seedUser();
  seedPatterns(1, owner.id);
}

const projectsSection = () => screen.getByRole("region", { name: "Projects" });
/** The "Project" dropdown on the file page, and the text of its chosen option. */
const projectDropdown = () =>
  within(projectsSection()).getByRole<HTMLSelectElement>("combobox", { name: "Choose project" });
const chosenProject = () => projectDropdown().selectedOptions[0]?.textContent;

async function openProjects(path = `/patterns/${String(PATTERN)}`) {
  renderRoute(path);
  return screen.findByRole("region", { name: "Projects" });
}

/** Turn on Edit notes. */
async function editNotes(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: "Edit notes" }));
}

/** The column left of the PDF, headed with the project's name. */
const projectColumn = (name: string) =>
  screen.findByRole("complementary", { name: `${name} notes, page 1` });
const patternColumn = () => screen.getByRole("complementary", { name: "Other notes, page 1" });

async function fillProject(user: UserEvent, fields: { name?: string }) {
  const form = screen.getByRole("form", { name: "New project" });
  if (fields.name) await user.type(within(form).getByLabelText("Project name"), fields.name);
  return form;
}

describe("The project tabs on a file", () => {
  it("says it is loading until the projects arrive", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Arrived" });
    server.use(
      http.get(PROJECTS_URL, async () => {
        // The page asks for projects as soon as it opens, alongside the file itself.
        await delay(300);
        return undefined; // Fall through to the normal handler.
      }),
    );
    const projects = await openProjects();

    expect(within(projects).getByText("Loading projects…")).toBeVisible();
    expect(await screen.findByRole("option", { name: "Arrived · 12" })).toBeInTheDocument();
  });

  it("says when the file is in no project yet", async () => {
    seedOwnPattern();
    const projects = await openProjects();

    expect(
      await within(projects).findByText(
        "Add this file to a project to record the size you are cutting.",
      ),
    ).toBeVisible();
    expect(within(projects).getByRole("button", { name: "+ Add to project" })).toBeVisible();
  });

  it("explains a failed load, and Try again loads the projects", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Back again" });
    // Failing until she presses Try again, however many times the page asks.
    server.use(
      http.get(PROJECTS_URL, () => error(500, "server_error", "The server had a problem.")),
    );
    const user = userEvent.setup();
    const projects = await openProjects();

    const alert = await within(projects).findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn’t load this file’s projects. The server had a problem.",
    );
    server.resetHandlers();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("option", { name: "Back again · 12" })).toBeInTheDocument();
    expect(within(projectsSection()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows each make's name, size and materials, and says when one was not recorded (AT-7.3)", async () => {
    seedOwnPattern();
    seedProject(PATTERN, {
      name: "Linen dress",
      size: "12",
      material_notes: "Washed linen, olive",
    });
    seedProject(PATTERN, { name: "Toile", size: null });
    const user = userEvent.setup();
    const projects = await openProjects();

    expect(
      await within(projects).findByRole("option", { name: "Linen dress · 12" }),
    ).toBeInTheDocument();
    expect(within(projects).getByRole("option", { name: "Toile · no size" })).toBeInTheDocument();
    const panel = within(projects).getByRole("group", { name: "Linen dress, size 12" });
    expect(within(panel).getByText("Washed linen, olive")).toBeVisible();

    await user.selectOptions(projectDropdown(), "Toile · no size");
    const toile = within(projects).getByRole("group", { name: "Toile, no size" });
    expect(within(toile).getByRole("textbox", { name: "Size for Toile" })).toHaveValue("");
    expect(within(toile).getByRole("textbox", { name: "Size for Toile" })).toHaveAttribute(
      "placeholder",
      "Not recorded",
    );
    expect(within(toile).getByText("No materials recorded.")).toBeVisible();
  });

  it("only shows the projects of this file", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    seedProject(PATTERN, { name: "Dress make" });
    seedProject(PATTERN + 1, { name: "Other pattern's make" });
    const projects = await openProjects();

    expect(
      await within(projects).findByRole("option", { name: /^Dress make/ }),
    ).toBeInTheDocument();
    expect(within(projects).getAllByRole("option")).toHaveLength(1);
    expect(within(projects).queryByText("Other pattern's make")).not.toBeInTheDocument();
  });
});

describe("Per-pattern materials shared by the reader and project folder", () => {
  it("saves ordered materials from the PDF reader and shows them in the project folder", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const project = seedOwnProject(owner.id, { name: "Winter coat" });
    const filing = seedFiled(project.id, PATTERN, "12");
    const user = userEvent.setup();
    const { router } = renderRoute(`/patterns/${String(PATTERN)}`);

    const editor = await screen.findByRole("region", { name: "Materials for Winter coat" });
    await user.click(within(editor).getByRole("button", { name: "Edit materials" }));
    await user.click(within(editor).getByRole("button", { name: "Add material" }));
    await user.type(within(editor).getByLabelText("Material name"), "Heavy wool");
    await user.type(within(editor).getByLabelText("Quantity (optional)"), "3");
    await user.type(within(editor).getByLabelText("Unit (optional)"), "yards");
    await user.type(within(editor).getByLabelText("Material notes"), "Wash first");
    await user.click(within(editor).getByRole("button", { name: "Save materials" }));

    await waitFor(() => {
      expect(filing.material_notes).toBe("Wash first");
      expect(filing.materials).toMatchObject([
        { name: "Heavy wool", quantity: "3", unit: "yards" },
      ]);
    });
    expect(filing.size).toBe("12");
    await act(async () => {
      await router.navigate(`/projects/${String(project.id)}`);
    });
    const folderEditor = await screen.findByRole("region", { name: "Materials for Winter coat" });
    expect(within(folderEditor).getByText(/Heavy wool/)).toBeVisible();
    expect(within(folderEditor).getByText("Wash first")).toBeVisible();
  });
});

describe("Assign to project (AT-7.1, AT-7.2; folders from SCRUM-26)", () => {
  /** Open the Assign window from the pattern page. Returns it. */
  async function openAssign(user: UserEvent) {
    const projects = await openProjects();
    await user.click(await within(projects).findByRole("button", { name: "+ Add to project" }));
    return screen.getByRole("dialog", { name: "Assign “Pattern 1” to projects" });
  }

  it("ticks the projects the pattern is in, and Save adds and removes it", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const summer = seedOwnProject(owner.id, { name: "Summer" });
    const winter = seedOwnProject(owner.id, { name: "Winter" });
    seedFiled(summer.id, PATTERN, "12");
    const user = userEvent.setup();
    const dialog = await openAssign(user);

    expect(await within(dialog).findByRole("checkbox", { name: "Summer" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: "Winter" })).not.toBeChecked();
    await user.click(within(dialog).getByRole("checkbox", { name: "Summer" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Winter" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await within(projectsSection()).findByText(
        "“Pattern 1” added to “Winter” and taken out of “Summer”.",
      ),
    ).toHaveFocus();
    expect(fake.filed.filter((f) => f.active).map((f) => f.project_id)).toEqual([winter.id]);
    // The old filing is still available for restoration.
    expect(fake.filed.find((f) => f.project_id === summer.id)?.active).toBe(false);
    expect(
      await within(projectsSection()).findByRole("option", { name: "Winter · no size" }),
    ).toBeInTheDocument();
    expect(
      within(projectsSection()).queryByRole("option", { name: /^Summer/ }),
    ).not.toBeInTheDocument();
  });

  it("offers every project alphabetically, with the ones it is in ticked", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedOwnProject(owner.id, { name: "Sewing" });
    const dresses = seedOwnProject(owner.id, { name: "Dresses" });
    seedOwnProject(owner.id, { name: "Fall 2026" });
    seedFiled(dresses.id, PATTERN, "12");
    const user = userEvent.setup();
    const dialog = await openAssign(user);

    await within(dialog).findByRole("checkbox", { name: "Fall 2026" });
    expect(
      within(dialog)
        .getAllByRole("checkbox")
        .map((box) => [box.closest("label")?.textContent, (box as HTMLInputElement).checked]),
    ).toEqual([
      ["Dresses", true],
      ["Fall 2026", false],
      ["Sewing", false],
    ]);
  });

  it("starts a new project in the window, ticked, and saves its size (AT-7.1)", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const dialog = await openAssign(user);
    await within(dialog).findByText("No projects yet. Start one below.");

    await user.click(within(dialog).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "  Linen dress " });
    await user.click(within(dialog).getByRole("button", { name: "Save project" }));
    expect(await within(dialog).findByRole("checkbox", { name: "Linen dress" })).toBeChecked();
    await user.type(within(dialog).getByLabelText("Size you are cutting"), "12");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await within(projectsSection()).findByRole("option", { name: "Linen dress · 12" }),
    ).toBeInTheDocument();
    expect(within(projectsSection()).getByText("No materials recorded.")).toBeVisible();
    expect(fake.filed.map((f) => [f.pattern_id, f.size])).toEqual([[PATTERN, "12"]]);
  });

  it("keeps a second make of the same name as its own record (AT-7.2)", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const first = seedOwnProject(owner.id, { name: "Summer dress" });
    seedFiled(first.id, PATTERN, "12");
    const user = userEvent.setup();
    const dialog = await openAssign(user);
    await within(dialog).findByRole("checkbox", { name: "Summer dress" });

    await user.click(within(dialog).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Summer dress" });
    await user.click(within(dialog).getByRole("button", { name: "Save project" }));
    await waitFor(() => {
      expect(within(dialog).getAllByRole("checkbox", { name: "Summer dress" })).toHaveLength(2);
    });
    await user.type(within(dialog).getByLabelText("Size you are cutting"), "14");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await within(projectsSection()).findByText(/added to “Summer dress”/);
    const options = await within(projectsSection()).findAllByRole("option", {
      name: /^Summer dress/,
    });
    expect(options.map((option) => option.textContent)).toEqual([
      "Summer dress · 12",
      "Summer dress · 14",
    ]);
  });

  it("asks for a name, tied to the name box, and starts nothing", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const dialog = await openAssign(user);
    await within(dialog).findByText("No projects yet. Start one below.");

    await user.click(within(dialog).getByRole("button", { name: "New project" }));
    await user.click(within(dialog).getByRole("button", { name: "Save project" }));

    const name = within(dialog).getByLabelText("Project name");
    expect(name).toHaveAccessibleDescription(/Enter a name for this project\./);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(fake.ownProjects).toEqual([]);
  });

  it("refuses a size that is too long, tied to the size box", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedOwnProject(owner.id, { name: "Dress" });
    const user = userEvent.setup();
    const dialog = await openAssign(user);

    await user.click(await within(dialog).findByRole("checkbox", { name: "Dress" }));
    // Pasted rather than typed: 101 keystrokes would slow the suite for no gain.
    await user.click(within(dialog).getByLabelText("Size you are cutting"));
    await user.paste("x".repeat(101));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(within(dialog).getByLabelText("Size you are cutting")).toHaveAccessibleDescription(
      /Sizes must be 100 characters or fewer\./,
    );
    expect(fake.filed).toEqual([]);
  });

  it("does not show the retired project-wide Fabric field", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const dialog = await openAssign(user);
    await within(dialog).findByText("No projects yet. Start one below.");

    await user.click(within(dialog).getByRole("button", { name: "New project" }));
    expect(within(dialog).queryByLabelText(/^Fabric description/)).not.toBeInTheDocument();
    await fillProject(user, { name: "Dress" });
    await user.click(within(dialog).getByRole("button", { name: "Save project" }));
    expect(await within(dialog).findByRole("checkbox", { name: "Dress" })).toBeChecked();
  });

  it("explains a project it could not be added to, and stays open", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedOwnProject(owner.id, { name: "Dress" });
    server.use(
      http.post("*/api/v1/projects/:id/patterns", () =>
        error(409, "pattern_already_in_project", "It is already in that project."),
      ),
    );
    const user = userEvent.setup();
    const dialog = await openAssign(user);

    await user.click(await within(dialog).findByRole("checkbox", { name: "Dress" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Some projects weren’t changed: “Dress” (It is already in that project.).",
    );
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("Cancel and Escape close the window without saving, back on + Add to project", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedOwnProject(owner.id, { name: "Dress" });
    const user = userEvent.setup();
    let dialog = await openAssign(user);
    await user.click(await within(dialog).findByRole("checkbox", { name: "Dress" }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    const assign = within(projectsSection()).getByRole("button", { name: "+ Add to project" });
    expect(assign).toHaveFocus();

    await user.click(assign);
    dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("checkbox", { name: "Dress" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(assign).toHaveFocus();
    expect(fake.filed).toEqual([]);
  });
});

describe("Selected-project notes left and all other PDF notes right (AT-7.4 to AT-7.7)", () => {
  it("keeps legacy PDF notes visible when there is no selected project", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "Old pattern note", project_id: null, origin_project_name: null });
    const user = userEvent.setup();
    await openProjects();
    await editNotes(user);
    const other = patternColumn();
    expect(await within(other).findByText("Old pattern note")).toBeVisible();
    expect(within(other).queryByRole("button", { name: /Add.*note/ })).not.toBeInTheDocument();
    expect(screen.getByText("Add it to a project to write notes.", { exact: false })).toBeVisible();
  });

  it("shows the first project's notes on the left when the link names none", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    seedNote(PATTERN, { body: "For every make" });
    seedNote(PATTERN, { body: "Only Project One", project_id: project.id });
    await openProjects();

    const projectNotes = await projectColumn("Project One");
    expect(await within(projectNotes).findByText("Only Project One")).toBeVisible();
    expect(within(projectNotes).queryByText("For every make")).not.toBeInTheDocument();
    expect(within(patternColumn()).getByText("For every make")).toBeVisible();
    expect(within(patternColumn()).queryByText("Only Project One")).not.toBeInTheDocument();
    // The project picker and size moved to the top of the page (Sprint 4 item 5).
    expect(
      within(projectNotes).queryByRole("combobox", { name: "Choose project" }),
    ).not.toBeInTheDocument();
  });

  it("saves a note for the project on the page she is reading (AT-7.5)", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    const user = userEvent.setup();
    await openProjects();
    await editNotes(user);
    const projectNotes = await projectColumn("Project One");
    await within(projectNotes).findByText("No Project One notes on this page.");

    await user.click(
      within(projectNotes).getByRole("button", { name: "Add a note for Project One" }),
    );
    await user.type(
      within(projectNotes).getByLabelText("New note for Project One, page 1"),
      "Lengthened the hem 3 cm",
    );
    await user.click(within(projectNotes).getByRole("button", { name: "Save note" }));

    expect(await within(projectNotes).findByText("Note saved.")).toHaveFocus();
    expect(within(projectNotes).getByText("Lengthened the hem 3 cm")).toBeVisible();
    expect(within(patternColumn()).queryByText("Lengthened the hem 3 cm")).not.toBeInTheDocument();
    expect(
      fake.notes.map(({ project_id, page_number, body }) => [project_id, page_number, body]),
    ).toEqual([[project.id, 1, "Lengthened the hem 3 cm"]]);
  });

  it("requires a selected project for new PDF notes and labels their origin", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);
    await editNotes(user);
    const other = patternColumn();
    await within(other).findByText("No other notes on this page.");
    expect(within(other).queryByRole("button", { name: /Add.*note/ })).not.toBeInTheDocument();
    const selected = await projectColumn("Project One");
    await user.click(within(selected).getByRole("button", { name: "Add a note for Project One" }));
    await user.type(
      within(selected).getByLabelText("New note for Project One, page 1"),
      "Easier to do step 8 first",
    );
    await user.click(within(selected).getByRole("button", { name: "Save note" }));
    expect(await within(selected).findByText("Easier to do step 8 first")).toBeVisible();
    // Its own column doesn't repeat the project's name on the note.
    expect(
      within(selected).queryByText("Project One", { selector: "li p" }),
    ).not.toBeInTheDocument();
    expect(fake.notes.map(({ project_id, body }) => [project_id, body])).toEqual([
      [project.id, "Easier to do step 8 first"],
    ]);
  });

  it("never shows one project's notes as another's, and the picker switches (AT-7.6)", async () => {
    seedOwnPattern();
    const one = seedProject(PATTERN, { name: "Project One" });
    const two = seedProject(PATTERN, { name: "Project Two" });
    seedNote(PATTERN, { body: "One's note", project_id: one.id });
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(two.id)}`);

    const twoNotes = await projectColumn("Project Two");
    expect(await within(twoNotes).findByText("No Project Two notes on this page.")).toBeVisible();
    // The PDF's notes stay visible when a different project is selected.
    expect(within(patternColumn()).getByText("One's note")).toBeVisible();
    expect(within(patternColumn()).getByText("Project One", { selector: "li p" })).toBeVisible();

    expect(chosenProject()).toMatch(/^Project Two/);
    await user.selectOptions(projectDropdown(), String(one.id));

    const oneNotes = await projectColumn("Project One");
    expect(await within(oneNotes).findByText("One's note")).toBeVisible();
    expect(within(patternColumn()).queryByText("One's note")).not.toBeInTheDocument();
  });

  it("reopening the pattern with its project shows both notes where they belong (AT-7.7)", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    seedNote(PATTERN, { body: "Pattern-wide", created_at: "2026-10-01T10:00:00Z" });
    seedNote(PATTERN, {
      body: "Project only",
      project_id: project.id,
      created_at: "2026-10-01T11:00:00Z",
    });
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);

    const projectNotes = await projectColumn("Project One");
    expect(await within(projectNotes).findByText("Project only")).toBeVisible();
    expect(within(projectNotes).queryByText("Pattern-wide")).not.toBeInTheDocument();
    expect(within(patternColumn()).getByText("Pattern-wide")).toBeVisible();
    expect(within(patternColumn()).queryByText("Project only")).not.toBeInTheDocument();
    // The notes are always on show, so the project dropdown has no button for them.
    expect(chosenProject()).toMatch(/^Project One/);
    expect(
      within(projectsSection()).queryByRole("button", { name: /notes/ }),
    ).not.toBeInTheDocument();
  });

  it("explains a failed project load beside the PDF, and Try again loads it", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Back again" });
    server.use(
      http.get(PROJECTS_URL, () => error(500, "server_error", "The server had a problem.")),
    );
    const user = userEvent.setup();
    await openProjects();

    const column = await projectColumn("Project");
    expect(
      await within(column).findByText(
        "We couldn’t load this pattern’s projects. The server had a problem.",
      ),
    ).toBeVisible();
    server.resetHandlers();
    await user.click(within(column).getByRole("button", { name: "Try again" }));

    expect(await projectColumn("Back again")).toBeVisible();
  });

  it("says when the pattern is in no project, and offers to assign it", async () => {
    seedOwnPattern();
    seedNote(PATTERN, { body: "For every make" });
    const user = userEvent.setup();
    await openProjects();

    const projectNotes = await projectColumn("Project");
    expect(
      await within(projectNotes).findByText(
        "This pattern isn’t in a project yet. Add it to a project to write notes.",
      ),
    ).toBeVisible();
    await user.click(within(projectNotes).getByRole("button", { name: "Assign to project" }));

    expect(screen.getByRole("dialog", { name: /^Assign “.+” to projects$/ })).toBeVisible();
  });
});

describe("Privacy (AT-7.8)", () => {
  it("another user's direct link to a project shows nothing of it", async () => {
    const owner = seedUser({ signedIn: false });
    seedPatterns(1, owner.id);
    const project = seedProject(PATTERN, { name: "Private make" });
    seedNote(PATTERN, { body: "Private note", project_id: project.id });
    seedUser({ username: "someone_else" });
    renderRoute(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);

    expect(await screen.findByRole("heading", { name: "Pattern not found" })).toBeVisible();
    expect(screen.queryByText("Private make")).not.toBeInTheDocument();
    expect(screen.queryByText("Private note")).not.toBeInTheDocument();
  });
});

describe("Projects while offline", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
  let online = true;

  beforeEach(() => {
    online = true;
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  });

  afterEach(() => {
    // TanStack Query hears the "offline" event too and would pause the next test's saves.
    onlineManager.setOnline(true);
    if (original) Object.defineProperty(navigator, "onLine", original);
    else Reflect.deleteProperty(navigator, "onLine");
  });

  it("keeps the projects readable but offers no way to add one", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Linen dress" });
    const projects = await openProjects();
    await within(projects).findByRole("option", { name: "Linen dress · 12" });

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(chosenProject()).toBe("Linen dress · 12");
    expect(projectDropdown()).toBeVisible();
    expect(within(projects).getByText("Materials are read-only while offline.")).toBeVisible();
    expect(
      within(projects).queryByRole("button", { name: "+ Add to project" }),
    ).not.toBeInTheDocument();
  });
});

describe("The way back from a file", () => {
  it("goes back to the project the file was opened under, by its name", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const project = seedOwnProject(owner.id, { name: "Winter coat" });
    seedFiled(project.id, PATTERN);
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);

    await user.click(await screen.findByRole("button", { name: "Back to Winter coat" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Winter coat" })).toBeVisible();
  });

  it("goes back to My library when the file wasn't opened under a project", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedFiled(seedOwnProject(owner.id, { name: "Winter coat" }).id, PATTERN);
    await openProjects();

    expect(screen.getByRole("button", { name: "Pattern Library" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Back to Winter coat" })).not.toBeInTheDocument();
  });
});
