/**
 * Project lifecycle checklist (draft AT-12.x): each project has steps she ticks off,
 * adds, renames, reorders and removes, and its progress shows on its project tile.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, liveSteps, seedOwnProject, seedSteps, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

const STEPS_URL = "*/api/v1/projects/:id/checklist-steps";

function seedProjectWithSteps(steps: Parameters<typeof seedSteps>[1]) {
  const owner = seedUser();
  const project = seedOwnProject(owner.id, { name: "Linen dress" });
  seedSteps(project.id, steps);
  return project;
}

const checklist = () => screen.getByRole("region", { name: "Checklist" });
const stepList = async () => within(await screen.findByRole("list", { name: "Steps" }));
/** The steps in the order shown, read from each checkbox's label. */
const stepTexts = () =>
  within(screen.getByRole("list", { name: "Steps" }))
    .getAllByRole<HTMLInputElement>("checkbox")
    .map((box) => box.labels?.[0]?.textContent);

async function chooseFromStepMenu(stepText: string, item: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: `More for ${stepText}` }));
  await user.click(screen.getByRole("menuitem", { name: item }));
}

describe("A project's checklist", () => {
  it("says it is loading while the steps are on their way", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    server.use(
      http.get(STEPS_URL, async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute(`/projects/${String(project.id)}`);

    expect(await screen.findByText("Loading the checklist…")).toBeVisible();
  });

  it("shows its steps, which are ticked, and how many are done", async () => {
    const project = seedProjectWithSteps([
      { text: "Wash and dry the fabric", done: true },
      "Cut the fabric",
      "Sew",
    ]);
    renderRoute(`/projects/${String(project.id)}`);

    const steps = await stepList();
    expect(steps.getByRole("checkbox", { name: "Wash and dry the fabric" })).toBeChecked();
    expect(steps.getByRole("checkbox", { name: "Cut the fabric" })).not.toBeChecked();
    expect(within(checklist()).getByText("1 of 3 steps done")).toBeVisible();
    // Done is shown by the tick and a line through the words, not by colour alone.
    expect(steps.getByText("Wash and dry the fabric")).toHaveClass("line-through");
  });

  it("says so when the project has no steps, and still offers to add one", async () => {
    const project = seedProjectWithSteps([]);
    renderRoute(`/projects/${String(project.id)}`);

    expect(await screen.findByText("No steps yet.")).toBeVisible();
    expect(within(checklist()).getByRole("textbox", { name: "New step" })).toBeVisible();
  });

  it("explains a failed load and loads again when she tries again", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    server.use(
      http.get(STEPS_URL, () => error(500, "server_error", "The server had a problem."), {
        once: true,
      }),
    );
    renderRoute(`/projects/${String(project.id)}`);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load the checklist.");
    await userEvent.setup().click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("checkbox", { name: "Sew" })).toBeVisible();
  });

  it("ticks a step and counts it", async () => {
    const project = seedProjectWithSteps(["Cut the fabric", "Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    const sew = (await stepList()).getByRole("checkbox", { name: "Sew" });

    await userEvent.setup().click(sew);

    expect(sew).toBeChecked();
    expect(await within(checklist()).findByText("1 of 2 steps done")).toBeVisible();
    expect(liveSteps(project.id).find((s) => s.text === "Sew")?.done_at).not.toBeNull();
  });

  it("ticks a step from the keyboard with the space bar", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    const sew = (await stepList()).getByRole("checkbox", { name: "Sew" });
    const user = userEvent.setup();

    sew.focus();
    await user.keyboard(" ");

    expect(await within(checklist()).findByText("1 of 1 step done")).toBeVisible();
    expect(sew).toBeChecked();
  });

  it("unticks a step ticked by mistake", async () => {
    const project = seedProjectWithSteps([{ text: "Sew", done: true }]);
    renderRoute(`/projects/${String(project.id)}`);
    const sew = (await stepList()).getByRole("checkbox", { name: "Sew" });

    await userEvent.setup().click(sew);

    expect(await within(checklist()).findByText("0 of 1 step done")).toBeVisible();
    expect(sew).not.toBeChecked();
    expect(liveSteps(project.id)[0]?.done_at).toBeNull();
  });

  it("treats a step already ticked on her other device as done, with no error", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    const sew = (await stepList()).getByRole("checkbox", { name: "Sew" });
    // Ticked elsewhere after this page loaded.
    const stored = liveSteps(project.id)[0];
    if (stored) stored.done_at = "2026-12-01T12:00:00Z";

    await userEvent.setup().click(sew);

    expect(await within(checklist()).findByText("1 of 1 step done")).toBeVisible();
    expect(sew).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says when a tick could not be saved, and shows the step as not done", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    server.use(
      http.post(`${STEPS_URL}/:stepId/complete`, () =>
        error(500, "server_error", "The server had a problem."),
      ),
    );
    renderRoute(`/projects/${String(project.id)}`);
    const sew = (await stepList()).getByRole("checkbox", { name: "Sew" });

    await userEvent.setup().click(sew);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t tick “Sew”.");
    await waitFor(() => {
      expect(sew).not.toBeChecked();
    });
  });

  it("adds her own step at the end", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox", { name: "New step" }), "Add buttons");
    await user.click(screen.getByRole("button", { name: "Add step" }));

    expect(await screen.findByRole("checkbox", { name: "Add buttons" })).not.toBeChecked();
    expect(stepTexts()).toEqual(["Sew", "Add buttons"]);
    expect(screen.getByText("Added “Add buttons”.")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "New step" })).toHaveValue("");
  });

  it("refuses a step with no words, with the message on the New step box", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox", { name: "New step" }), "   ");
    await user.click(screen.getByRole("button", { name: "Add step" }));

    expect(screen.getByRole("textbox", { name: "New step" })).toHaveAccessibleDescription(
      /Write what the step is\./,
    );
    expect(liveSteps(project.id)).toHaveLength(1);
  });

  it("renames a step from its ⋯ menu", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();
    const user = userEvent.setup();

    await chooseFromStepMenu("Sew", "Rename…");
    const box = screen.getByRole("textbox", { name: "Rename “Sew”" });
    await user.clear(box);
    await user.type(box, "Sew bodice");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("checkbox", { name: "Sew bodice" })).toBeVisible();
    expect(liveSteps(project.id)[0]?.text).toBe("Sew bodice");
  });

  it("refuses to rename a step to nothing, with the message on the rename box", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();
    const user = userEvent.setup();

    await chooseFromStepMenu("Sew", "Rename…");
    const box = screen.getByRole("textbox", { name: "Rename “Sew”" });
    await user.clear(box);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(box).toHaveAccessibleDescription(/Write what the step is\./);
    expect(liveSteps(project.id)[0]?.text).toBe("Sew");
  });

  it("leaves a step as it was when she cancels a rename", async () => {
    const project = seedProjectWithSteps(["Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();
    const user = userEvent.setup();

    await chooseFromStepMenu("Sew", "Rename…");
    await user.type(screen.getByRole("textbox", { name: "Rename “Sew”" }), " more");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("checkbox", { name: "Sew" })).toBeVisible();
    expect(liveSteps(project.id)[0]?.text).toBe("Sew");
  });

  it("moves steps up and down from their ⋯ menus", async () => {
    const project = seedProjectWithSteps(["Cut the fabric", "Wash and dry the fabric", "Sew"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();

    await chooseFromStepMenu("Wash and dry the fabric", "Move up");
    await waitFor(() => {
      expect(stepTexts()).toEqual(["Wash and dry the fabric", "Cut the fabric", "Sew"]);
    });
    await chooseFromStepMenu("Cut the fabric", "Move down");
    await waitFor(() => {
      expect(stepTexts()).toEqual(["Wash and dry the fabric", "Sew", "Cut the fabric"]);
    });
    expect(screen.getByText("Moved “Cut the fabric” to step 3.")).toBeVisible();
  });

  it("offers no Move up on the first step and no Move down on the last", async () => {
    seedProjectWithSteps(["First", "Last"]);
    renderRoute(`/projects/${String(fake.ownProjects[0]?.id)}`);
    await stepList();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "More for First" }));
    expect(screen.queryByRole("menuitem", { name: "Move up" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "More for Last" }));
    expect(screen.queryByRole("menuitem", { name: "Move down" })).not.toBeInTheDocument();
  });

  it("removes a step from its ⋯ menu and counts only the steps left", async () => {
    const project = seedProjectWithSteps([{ text: "Sew", done: true }, "Make a test version"]);
    renderRoute(`/projects/${String(project.id)}`);
    await stepList();

    await chooseFromStepMenu("Make a test version", "Remove");

    expect(await screen.findByText("Removed “Make a test version”.")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Make a test version" })).not.toBeInTheDocument();
    expect(within(checklist()).getByText("1 of 1 step done")).toBeVisible();
  });
});

describe("Progress on the Projects page", () => {
  it("shows how many steps are done on each project's tile", async () => {
    seedProjectWithSteps([{ text: "Wash", done: true }, "Cut", "Sew"]);
    renderRoute("/projects");

    const grid = await screen.findByRole("list", { name: "Your projects" });
    expect(within(grid).getByText("1 of 3 steps done")).toBeVisible();
  });

  it("starts a new project with the starter steps, none done", async () => {
    seedUser();
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New project" }));
    await user.type(screen.getByRole("textbox", { name: /name/i }), "Wool coat");
    await user.click(screen.getByRole("button", { name: /save|create/i }));

    const grid = await screen.findByRole("list", { name: "Your projects" });
    expect(await within(grid).findByText("0 of 9 steps done")).toBeVisible();
  });
});
