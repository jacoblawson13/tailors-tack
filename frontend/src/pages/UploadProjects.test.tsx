import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, seedOwnProject, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

const pdf = () => new File(["%PDF-1.7 test"], "chloe.pdf", { type: "application/pdf" });

async function openUpload() {
  renderRoute("/patterns/new");
  await screen.findByRole("heading", { name: "Upload" });
  // Projects sit in the folded "Tags and projects" section.
  const more = screen.getByRole("button", { name: /Tags and projects/ });
  expect(more).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(more);
  return screen.getByRole("group", { name: "Projects" });
}

async function fillPattern(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Title"), "Chloe Dress");
  await user.upload(screen.getByLabelText("File"), pdf());
}

describe("Filing a pattern under projects as it is added", () => {
  it("lists her projects to choose from", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Summer outfit" });
    seedOwnProject(owner.id, { name: "Wool coat" });

    const group = await openUpload();

    expect(await within(group).findByRole("checkbox", { name: "Summer outfit" })).toBeVisible();
    expect(within(group).getByRole("checkbox", { name: "Wool coat" })).not.toBeChecked();
  });

  it("offers only a new project when she has none yet", async () => {
    seedUser();

    const group = await openUpload();

    expect(await within(group).findByLabelText("New project (optional)")).toBeVisible();
    expect(within(group).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("offers a working retry when her projects fail to load", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Summer outfit" });
    server.use(
      http.get("*/api/v1/projects", () => error(500, "server_error", "Broke."), { once: true }),
    );
    const user = userEvent.setup();

    const group = await openUpload();
    await user.click(await within(group).findByRole("button", { name: "Try again" }));

    expect(await within(group).findByRole("checkbox", { name: "Summer outfit" })).toBeVisible();
  });

  it("files the new pattern under a chosen project and a new one, at the size given", async () => {
    const owner = seedUser();
    const outfit = seedOwnProject(owner.id, { name: "Summer outfit" });
    const user = userEvent.setup();

    const group = await openUpload();
    await user.click(await within(group).findByRole("checkbox", { name: "Summer outfit" }));
    await user.type(within(group).getByLabelText("New project (optional)"), "Toile");
    await user.type(within(group).getByLabelText("Size you are cutting (optional)"), "12");
    await fillPattern(user);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(
      await screen.findByText(/Added “Chloe Dress” to your library and filed it under 2 projects/),
    ).toBeVisible();
    const toile = fake.ownProjects.find((p) => p.name === "Toile");
    expect(fake.filed.map((f) => [f.project_id, f.pattern_title, f.size])).toEqual([
      [outfit.id, "Chloe Dress", "12"],
      [toile?.id, "Chloe Dress", "12"],
    ]);
  });

  it("adds the pattern without filing it when no project is chosen", async () => {
    seedUser();
    const user = userEvent.setup();

    await openUpload();
    await fillPattern(user);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByText(/Added “Chloe Dress” to your library\./)).toBeVisible();
    expect(fake.filed).toEqual([]);
  });

  it("still adds the pattern and says which project it could not be filed under", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Summer outfit" });
    server.use(
      http.post("*/api/v1/projects/:id/patterns", () =>
        error(409, "pattern_already_in_project", "Pattern is already in this project."),
      ),
    );
    const user = userEvent.setup();

    const group = await openUpload();
    await user.click(await within(group).findByRole("checkbox", { name: "Summer outfit" }));
    await fillPattern(user);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It’s in your library, but it wasn’t filed under “Summer outfit”",
    );
    expect(fake.patterns.map((p) => p.title)).toEqual(["Chloe Dress"]);
  });

  it("ties a too-long size's error to the size box and uploads nothing", async () => {
    seedUser();
    const user = userEvent.setup();

    const group = await openUpload();
    const size = within(group).getByLabelText("Size you are cutting (optional)");
    await user.click(size);
    await user.paste("x".repeat(101));
    await fillPattern(user);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(size).toHaveAccessibleDescription(/100 characters or fewer/);
    expect(fake.patterns).toEqual([]);
  });

  it("ties a too-long new project name's error to its box", async () => {
    seedUser();
    const user = userEvent.setup();

    const group = await openUpload();
    const name = within(group).getByLabelText("New project (optional)");
    await user.click(name);
    await user.paste("x".repeat(201));
    await fillPattern(user);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(name).toHaveAccessibleDescription(/200 characters or fewer/);
    expect(fake.patterns).toEqual([]);
  });
});
