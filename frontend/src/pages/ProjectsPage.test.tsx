import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

const PROJECTS_URL = "*/api/v1/projects";

describe("The Projects page", () => {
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
    expect(await screen.findByRole("heading", { name: "Arrived" })).toBeVisible();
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
    server.use(
      http.get(PROJECTS_URL, () => error(500, "server_error", "Something broke."), {
        once: true,
      }),
    );
    renderRoute("/projects");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load your projects.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Back again" })).toBeVisible();
  });

  it("lists each project with its fabric and the patterns filed under it, with sizes", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    const [dress, skirt] = fake.patterns;
    if (!dress || !skirt) throw new Error("Missing seeded patterns");
    const outfit = seedOwnProject(owner.id, { name: "Summer outfit", fabric: "Linen" });
    seedFiled(outfit.id, dress.id, "12");
    seedFiled(outfit.id, skirt.id, null);
    seedOwnProject(owner.id, { name: "Not started", fabric: null });
    renderRoute("/projects");

    const card = await screen.findByRole("listitem", { name: "Summer outfit" });
    expect(within(card).getByText(/Linen/)).toBeVisible();
    expect(await within(card).findByRole("link", { name: dress.title })).toHaveAttribute(
      "href",
      `/patterns/${String(dress.id)}`,
    );
    expect(within(card).getByText("· Size 12")).toBeVisible();
    expect(within(card).getByText("· Size not recorded")).toBeVisible();

    const empty = screen.getByRole("listitem", { name: "Not started" });
    expect(await within(empty).findByText("No patterns filed here yet.")).toBeVisible();
    expect(within(empty).getByText(/Not recorded/)).toBeVisible();
  });
});

describe("Starting a project", () => {
  it("is offered on the library screen and opens the form on the Projects page", async () => {
    seedUser();
    renderRoute("/patterns");

    await userEvent.click(await screen.findByRole("link", { name: "New project" }));

    const form = await screen.findByRole("form", { name: "New project" });
    expect(within(form).getByLabelText("Project name")).toHaveFocus();
  });

  it("saves a project and lists it", async () => {
    seedUser();
    renderRoute("/projects");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New project" }));
    const form = screen.getByRole("form", { name: "New project" });
    await user.type(within(form).getByLabelText("Project name"), "Wool coat");
    await user.type(within(form).getByLabelText(/^Fabric description/), "Melton wool");
    await user.click(within(form).getByRole("button", { name: "Save project" }));

    expect(await screen.findByText("Project “Wool coat” saved.")).toHaveFocus();
    expect(await screen.findByRole("heading", { name: "Wool coat" })).toBeVisible();
    expect(screen.queryByRole("form", { name: "New project" })).not.toBeInTheDocument();
    expect(fake.ownProjects.map((p) => [p.name, p.fabric])).toEqual([["Wool coat", "Melton wool"]]);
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

  it("ties a too-long fabric's error to the fabric box", async () => {
    seedUser();
    renderRoute("/projects?new=1");
    const user = userEvent.setup();

    const form = await screen.findByRole("form", { name: "New project" });
    await user.type(within(form).getByLabelText("Project name"), "Coat");
    const fabric = within(form).getByLabelText(/^Fabric description/);
    await user.click(fabric);
    await user.paste("x".repeat(1001));
    await user.click(within(form).getByRole("button", { name: "Save project" }));

    expect(fabric).toHaveAccessibleDescription(/1,000 characters or fewer/);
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
