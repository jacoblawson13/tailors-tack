import { act, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http } from "msw";

import { error, fake, seedNote, seedPatterns, seedProject, seedUser } from "../test/handlers";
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

async function openProjects(path = `/patterns/${String(PATTERN)}`) {
  renderRoute(path);
  return screen.findByRole("region", { name: "Projects" });
}

/** Open the notes sidebar. Returns it. */
async function openNotes(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  return screen.getByRole("complementary", { name: /^Notes for page/ });
}

async function fillProject(
  user: UserEvent,
  fields: { name?: string; size?: string; fabric?: string },
) {
  const form = screen.getByRole("form", { name: "New project" });
  if (fields.name) await user.type(within(form).getByLabelText("Project name"), fields.name);
  if (fields.size) await user.type(within(form).getByLabelText(/^Size/), fields.size);
  if (fields.fabric) {
    await user.type(within(form).getByLabelText("Fabric description"), fields.fabric);
  }
  return form;
}

describe("The Projects list on a pattern", () => {
  it("says it is loading until the projects arrive", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Arrived" });
    server.use(
      http.get(PROJECTS_URL, async () => {
        await delay(50);
        return undefined; // Fall through to the normal handler.
      }),
    );
    const projects = await openProjects();

    expect(within(projects).getByText("Loading projects…")).toBeVisible();
    expect(await within(projects).findByRole("heading", { name: "Arrived" })).toBeVisible();
  });

  it("says when the pattern has no projects yet", async () => {
    seedOwnPattern();
    const projects = await openProjects();

    expect(await within(projects).findByText("No projects yet.")).toBeVisible();
    expect(within(projects).getByRole("button", { name: "New project" })).toBeVisible();
  });

  it("explains a failed load, and Try again loads the projects", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Back again" });
    server.use(
      http.get(PROJECTS_URL, () => error(500, "server_error", "The server had a problem."), {
        once: true,
      }),
    );
    const user = userEvent.setup();
    const projects = await openProjects();

    const alert = await within(projects).findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn’t load this pattern’s projects. The server had a problem.",
    );
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await within(projects).findByRole("heading", { name: "Back again" })).toBeVisible();
    expect(within(projects).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows each make's name, size and fabric, and says when one was not recorded (AT-7.3)", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Linen dress", size: "12", fabric: "Washed linen, olive" });
    seedProject(PATTERN, { name: "Toile", size: null, fabric: null });
    const projects = await openProjects();

    const linen = await within(projects).findByRole("listitem", { name: "Linen dress" });
    expect(within(linen).getByText("12")).toBeVisible();
    expect(within(linen).getByText("Washed linen, olive")).toBeVisible();
    const toile = within(projects).getByRole("listitem", { name: "Toile" });
    expect(within(toile).getAllByText("Not recorded")).toHaveLength(2);
  });

  it("only shows the projects of this pattern", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    seedProject(PATTERN, { name: "Dress make" });
    seedProject(PATTERN + 1, { name: "Other pattern's make" });
    const projects = await openProjects();

    expect(await within(projects).findByRole("heading", { name: "Dress make" })).toBeVisible();
    expect(within(projects).queryByText("Other pattern's make")).not.toBeInTheDocument();
  });
});

describe("Creating a project (AT-7.1, AT-7.2)", () => {
  it("saves the name, size and fabric under this pattern and shows its notes", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    expect(within(projects).getByLabelText("Project name")).toHaveFocus();
    await fillProject(user, {
      name: "  Linen dress ",
      size: "12",
      fabric: "Washed linen, olive",
    });
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    expect(
      await within(projects).findByText(
        "Project “Linen dress” saved. Its notes are in the notes sidebar.",
      ),
    ).toHaveFocus();
    const card = within(projects).getByRole("listitem", { name: "Linen dress" });
    expect(within(card).getByText("Washed linen, olive")).toBeVisible();
    expect(await within(card).findByRole("button", { name: "Showing its notes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      fake.projects.map(({ pattern_id, name, size, fabric }) => [pattern_id, name, size, fabric]),
    ).toEqual([[PATTERN, "Linen dress", "12", "Washed linen, olive"]]);
  });

  it("keeps a second make of the same pattern as its own record", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Summer dress", size: "12", fabric: "Linen" });
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByRole("heading", { name: "Summer dress" });

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Summer dress", size: "14", fabric: "Silk crepe" });
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    await within(projects).findByText(/Project “Summer dress” saved/);
    const cards = within(projects).getAllByRole("listitem", { name: "Summer dress" });
    expect(cards.map((card) => within(card).getAllByRole("definition")[0]?.textContent)).toEqual([
      "12",
      "14",
    ]);
    expect(fake.projects).toHaveLength(2);
  });

  it("saves a project with only a name, leaving size and fabric not recorded", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Toile" });
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    const card = await within(projects).findByRole("listitem", { name: "Toile" });
    expect(within(card).getAllByText("Not recorded")).toHaveLength(2);
    expect(fake.projects[0]).toMatchObject({ size: null, fabric: null });
  });

  it("asks for a name, tied to the name box, and saves nothing", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { size: "12" });
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    const name = within(projects).getByLabelText("Project name");
    expect(name).toHaveAccessibleDescription(/Enter a name for this project\./);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(fake.projects).toEqual([]);
  });

  it("refuses a size that is too long, tied to the size box", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Dress" });
    // Pasted rather than typed: 101 keystrokes would slow the suite for no gain.
    await user.click(within(projects).getByLabelText(/^Size/));
    await user.paste("x".repeat(101));
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    const size = within(projects).getByLabelText(/^Size/);
    expect(size).toHaveAccessibleDescription(/Sizes must be 100 characters or fewer\./);
    expect(size).toHaveFocus();
    expect(fake.projects).toEqual([]);
  });

  it("refuses a fabric description that is too long, tied to the fabric box", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Dress" });
    await user.click(within(projects).getByLabelText("Fabric description"));
    await user.paste("x".repeat(1001));
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    const fabric = within(projects).getByLabelText("Fabric description");
    expect(fabric).toHaveAccessibleDescription(
      /Fabric descriptions must be 1,000 characters or fewer\./,
    );
    expect(fabric).toHaveFocus();
    expect(fake.projects).toEqual([]);
  });

  it("explains a project the server did not save, and keeps what she typed", async () => {
    seedOwnPattern();
    server.use(
      http.post(PROJECTS_URL, () => error(500, "server_error", "The server had a problem."), {
        once: true,
      }),
    );
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Linen dress" });
    await user.click(within(projects).getByRole("button", { name: "Save project" }));

    expect(await within(projects).findByRole("alert")).toHaveTextContent(
      "The project wasn’t saved. The server had a problem.",
    );
    expect(within(projects).getByLabelText("Project name")).toHaveValue("Linen dress");
  });

  it("Cancel and Escape close the form without saving, back on New project", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    const projects = await openProjects();
    await within(projects).findByText("No projects yet.");

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await fillProject(user, { name: "Never mind" });
    await user.click(within(projects).getByRole("button", { name: "Cancel" }));
    expect(within(projects).getByRole("button", { name: "New project" })).toHaveFocus();

    await user.click(within(projects).getByRole("button", { name: "New project" }));
    await user.keyboard("{Escape}");
    expect(within(projects).getByRole("button", { name: "New project" })).toHaveFocus();
    expect(fake.projects).toEqual([]);
  });
});

describe("Pattern notes and project notes in the sidebar (AT-7.4 to AT-7.7)", () => {
  it("without a project, shows the pattern's notes and says project notes are elsewhere", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    seedNote(PATTERN, { body: "For every make" });
    seedNote(PATTERN, { body: "Only Project One", project_id: project.id });
    const user = userEvent.setup();
    await openProjects();
    const notes = await openNotes(user);

    expect(await within(notes).findByText("For every make")).toBeVisible();
    expect(within(notes).queryByText("Only Project One")).not.toBeInTheDocument();
    expect(
      within(notes).getByText(/1 more note on this page belongs to a project\./),
    ).toBeVisible();
  });

  it("saves a note for the chosen project on the page she is reading (AT-7.5)", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    const user = userEvent.setup();
    const projects = await openProjects();
    await user.click(await within(projects).findByRole("button", { name: "Show its notes" }));
    const notes = await openNotes(user);
    const projectNotes = within(notes).getByRole("region", {
      name: "Project One notes for page 1",
    });
    await within(projectNotes).findByText("No notes for this project on this page yet.");

    await user.click(
      within(projectNotes).getByRole("button", { name: "Add a note for Project One" }),
    );
    await user.type(
      within(projectNotes).getByLabelText("New note for Project One, page 1"),
      "Lengthened the hem 3 cm",
    );
    await user.click(within(projectNotes).getByRole("button", { name: "Save note" }));

    expect(await within(notes).findByText("Note saved.")).toHaveFocus();
    expect(within(projectNotes).getByText("Lengthened the hem 3 cm")).toBeVisible();
    const patternNotes = within(notes).getByRole("region", { name: "Pattern notes for page 1" });
    expect(within(patternNotes).queryByText("Lengthened the hem 3 cm")).not.toBeInTheDocument();
    expect(
      fake.notes.map(({ project_id, page_number, body }) => [project_id, page_number, body]),
    ).toEqual([[project.id, 1, "Lengthened the hem 3 cm"]]);
  });

  it("saves a pattern note while a project is chosen, without giving it to the project (AT-7.4)", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);
    const notes = await openNotes(user);
    const patternNotes = within(notes).getByRole("region", { name: "Pattern notes for page 1" });
    await within(patternNotes).findByText("No pattern notes on this page yet.");

    await user.click(within(patternNotes).getByRole("button", { name: "Add a pattern note" }));
    await user.type(
      within(patternNotes).getByLabelText("New pattern note for page 1"),
      "Easier to do step 8 first",
    );
    await user.click(within(patternNotes).getByRole("button", { name: "Save note" }));

    expect(await within(patternNotes).findByText("Easier to do step 8 first")).toBeVisible();
    expect(fake.notes.map(({ project_id, body }) => [project_id, body])).toEqual([
      [null, "Easier to do step 8 first"],
    ]);
  });

  it("never shows one project's notes as another's (AT-7.6)", async () => {
    seedOwnPattern();
    const one = seedProject(PATTERN, { name: "Project One" });
    const two = seedProject(PATTERN, { name: "Project Two" });
    seedNote(PATTERN, { body: "One's note", project_id: one.id });
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(two.id)}`);
    const notes = await openNotes(user);

    const twoNotes = within(notes).getByRole("region", { name: "Project Two notes for page 1" });
    expect(
      await within(twoNotes).findByText("No notes for this project on this page yet."),
    ).toBeVisible();
    expect(within(notes).queryByText("One's note")).not.toBeInTheDocument();
    expect(
      within(notes).getByText(/1 more note on this page belongs to another project\./),
    ).toBeVisible();

    // Switching to Project One shows its note there.
    await user.click(
      within(projectsSection()).getByRole("button", {
        name: "Show its notes",
        description: "Project One",
      }),
    );
    const oneNotes = within(notes).getByRole("region", { name: "Project One notes for page 1" });
    expect(await within(oneNotes).findByText("One's note")).toBeVisible();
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
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);

    const card = await within(projectsSection()).findByRole("listitem", { name: "Project One" });
    expect(within(card).getByRole("button", { name: "Showing its notes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const notes = await openNotes(user);
    const patternNotes = within(notes).getByRole("region", { name: "Pattern notes for page 1" });
    const projectNotes = within(notes).getByRole("region", {
      name: "Project One notes for page 1",
    });
    expect(await within(patternNotes).findByText("Pattern-wide")).toBeVisible();
    expect(within(patternNotes).queryByText("Project only")).not.toBeInTheDocument();
    expect(within(projectNotes).getByText("Project only")).toBeVisible();
  });

  it("choosing the project again goes back to the pattern's notes only", async () => {
    seedOwnPattern();
    const project = seedProject(PATTERN, { name: "Project One" });
    seedNote(PATTERN, { body: "Project only", project_id: project.id });
    const user = userEvent.setup();
    await openProjects(`/patterns/${String(PATTERN)}?project=${String(project.id)}`);
    const notes = await openNotes(user);
    await within(notes).findByText("Project only");

    await user.click(
      await within(projectsSection()).findByRole("button", { name: "Showing its notes" }),
    );

    expect(within(notes).queryByText("Project only")).not.toBeInTheDocument();
    expect(within(notes).getByRole("button", { name: "Add a note" })).toBeVisible();
    expect(
      within(projectsSection()).getByRole("button", { name: "Show its notes" }),
    ).toHaveAttribute("aria-pressed", "false");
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
    if (original) Object.defineProperty(navigator, "onLine", original);
    else Reflect.deleteProperty(navigator, "onLine");
  });

  it("keeps the projects readable but offers no way to add one", async () => {
    seedOwnPattern();
    seedProject(PATTERN, { name: "Linen dress" });
    const projects = await openProjects();
    await within(projects).findByRole("heading", { name: "Linen dress" });

    online = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(within(projects).getByRole("heading", { name: "Linen dress" })).toBeVisible();
    expect(within(projects).getByText("Projects are read-only while offline.")).toBeVisible();
    expect(within(projects).queryByRole("button", { name: "New project" })).not.toBeInTheDocument();
  });
});
