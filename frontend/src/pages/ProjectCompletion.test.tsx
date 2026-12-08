/**
 * Sprint 5 feature 2: a project's sale price, completion date and photos of the
 * finished make, Mark complete / Mark in progress, and finding projects on the
 * Projects page by name and by Completed / In progress.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, seedOwnProject, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";
import { formatDay, parsePrice, today } from "../lib/finished";

const PHOTOS_URL = "*/api/v1/projects/:id/photos";

function seedProject(changes: Parameters<typeof seedOwnProject>[1] = {}) {
  const owner = seedUser();
  return seedOwnProject(owner.id, { name: "Fall dress", ...changes });
}

const finished = () => screen.getByRole("region", { name: "Finished" });

/** Open a project; its Finished section starts folded, so unfold it. */
async function openFinished(projectId: number) {
  renderRoute(`/projects/${String(projectId)}`);
  await userEvent.click(await screen.findByRole("button", { name: "Finished" }));
  return within(finished());
}

const stored = (id: number) => fake.ownProjects.find((p) => p.id === id);

describe("Money and dates", () => {
  it("reads prices in dollars and refuses what is not one", () => {
    expect(parsePrice("$1,200.5")).toEqual({ cents: 120050 });
    expect(parsePrice(" 85 ")).toEqual({ cents: 8500 });
    expect(parsePrice("")).toEqual({ cents: null });
    expect(parsePrice("twelve")).toEqual({ error: "Enter a price like 85 or 85.50." });
    expect(parsePrice("2000000")).toEqual({ error: "Enter a price of $1,000,000 or less." });
  });

  it("writes days the way Jacob asked, with the year", () => {
    expect(formatDay("2026-12-05")).toBe("Dec. 5, 2026");
    expect(formatDay("2026-05-01")).toBe("May 1, 2026");
    expect(today(new Date(2026, 0, 9))).toBe("2026-01-09");
  });
});

describe("A project's Finished section", () => {
  it("is folded and says the project is in progress", async () => {
    const project = seedProject({ sale_price_cents: 8500 });
    renderRoute(`/projects/${String(project.id)}`);

    const button = await screen.findByRole("button", { name: "Finished" });

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(finished()).toHaveTextContent("In progress · Sold for $85.00");
  });

  it("marks the project complete on today's date with the price she enters", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup();

    await user.click(section.getByRole("button", { name: "Mark complete" }));
    const dialog = screen.getByRole("dialog", { name: "Mark “Fall dress” complete?" });
    expect(within(dialog).getByLabelText("Completion date")).toHaveValue(today());
    await user.type(within(dialog).getByLabelText("Sale price (optional)"), "120");
    await user.click(within(dialog).getByRole("button", { name: "Mark complete" }));

    expect(await section.findByText("“Fall dress” is complete.")).toBeVisible();
    expect(stored(project.id)?.completed_on).toBe(today());
    expect(stored(project.id)?.sale_price_cents).toBe(12000);
    expect(section.getByRole("button", { name: "Mark in progress" })).toBeVisible();
  });

  it("ties a bad price to its box in the Mark complete window and saves nothing", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup();

    await user.click(section.getByRole("button", { name: "Mark complete" }));
    const dialog = screen.getByRole("dialog");
    const price = within(dialog).getByLabelText("Sale price (optional)");
    await user.type(price, "lots");
    await user.click(within(dialog).getByRole("button", { name: "Mark complete" }));

    expect(price).toHaveAccessibleDescription(
      expect.stringContaining("Enter a price like 85 or 85.50."),
    );
    expect(stored(project.id)?.completed_on ?? null).toBeNull();
  });

  it("needs a completion date to mark complete", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup();

    await user.click(section.getByRole("button", { name: "Mark complete" }));
    const dialog = screen.getByRole("dialog");
    const day = within(dialog).getByLabelText("Completion date");
    await user.clear(day);
    await user.click(within(dialog).getByRole("button", { name: "Mark complete" }));

    expect(day).toHaveAccessibleDescription(
      expect.stringContaining("Choose the day you finished it."),
    );
    expect(stored(project.id)?.completed_on ?? null).toBeNull();
  });

  it("shows the server's refusal when the project was completed elsewhere", async () => {
    const project = seedProject();
    server.use(
      http.post("*/api/v1/projects/:id/complete", () =>
        error(409, "project_already_complete", "This project is already complete."),
      ),
    );
    const section = await openFinished(project.id);
    const user = userEvent.setup();

    await user.click(section.getByRole("button", { name: "Mark complete" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Mark complete" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("This project is already complete.");
  });

  it("puts a complete project back in progress, keeping its price", async () => {
    const project = seedProject({ completed_on: "2026-12-05", sale_price_cents: 8500 });
    const section = await openFinished(project.id);

    await userEvent.click(section.getByRole("button", { name: "Mark in progress" }));

    expect(await section.findByText("Marked in progress.")).toBeVisible();
    expect(stored(project.id)?.completed_on).toBeNull();
    expect(stored(project.id)?.sale_price_cents).toBe(8500);
  });

  it("saves the sale price when she leaves the box, and clears it when emptied", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup();
    const price = section.getByLabelText("Sale price");

    await user.type(price, "49.99{Enter}");
    expect(await section.findByText("Sale price saved: $49.99.")).toBeVisible();
    expect(stored(project.id)?.sale_price_cents).toBe(4999);

    await user.clear(price);
    await user.tab();
    expect(await section.findByText("Sale price cleared.")).toBeVisible();
    expect(stored(project.id)?.sale_price_cents).toBeNull();
  });

  it("ties a bad sale price to its box", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const price = section.getByLabelText("Sale price");

    await userEvent.type(price, "-5{Enter}");

    expect(price).toHaveAccessibleDescription(
      expect.stringContaining("Enter a price like 85 or 85.50."),
    );
    expect(stored(project.id)?.sale_price_cents ?? null).toBeNull();
  });

  it("changes the completion date of a complete project", async () => {
    const project = seedProject({ completed_on: "2026-12-05" });
    const section = await openFinished(project.id);
    const user = userEvent.setup();
    const day = section.getByLabelText("Completion date");

    await user.clear(day);
    await user.type(day, "2026-12-01");
    await user.tab();

    expect(await section.findByText("Completion date saved: Dec. 1, 2026.")).toBeVisible();
    expect(stored(project.id)?.completed_on).toBe("2026-12-01");
  });
});

describe("Photos of the finished make", () => {
  it("says it is loading while the photos are on their way", async () => {
    const project = seedProject();
    server.use(
      http.get(PHOTOS_URL, async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    const section = await openFinished(project.id);

    expect(section.getByText("Loading photos…")).toBeVisible();
  });

  it("offers a working retry when the photos fail to load", async () => {
    const project = seedProject();
    let failed = false;
    server.use(
      http.get(PHOTOS_URL, () => {
        if (failed) return;
        failed = true;
        return error(500, "server_error", "Something broke.");
      }),
    );
    const section = await openFinished(project.id);

    const alert = await section.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load the photos.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await section.findByRole("list", { name: "Photos of the finished make" })).toBeVisible();
  });

  it("starts with only the Add photos box", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);

    const list = await section.findByRole("list", { name: "Photos of the finished make" });

    expect(within(list).queryAllByRole("img")).toHaveLength(0);
    expect(within(list).getByLabelText(/Add photos/)).toBeInTheDocument();
  });

  it("adds the photos she chooses and shows each one", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup({ applyAccept: false });

    await user.upload(await section.findByLabelText(/Add photos/), [
      new File(["a"], "front.jpg", { type: "image/jpeg" }),
      new File(["b"], "back.HEIC", { type: "image/heic" }),
    ]);

    expect(await section.findByText("2 photos added.")).toBeVisible();
    const pictures = await section.findAllByRole("img");
    expect(pictures.map((p) => p.getAttribute("alt"))).toEqual([
      "Photo 1 of the finished make (opens full size)",
      "Photo 2 of the finished make (opens full size)",
    ]);
  });

  it("says which file was refused", async () => {
    const project = seedProject();
    const section = await openFinished(project.id);
    const user = userEvent.setup({ applyAccept: false });

    await user.upload(await section.findByLabelText(/Add photos/), [
      new File(["%PDF"], "pattern.pdf", { type: "application/pdf" }),
    ]);

    expect(await section.findByRole("alert")).toHaveTextContent(
      "pattern.pdf: That is not a photo. Choose a JPG, PNG or HEIC file.",
    );
  });

  it("removes a photo only after she confirms", async () => {
    const project = seedProject();
    fake.projectPhotos.push({
      id: 900,
      project_id: project.id,
      width: 40,
      height: 30,
      created_at: "2026-12-07T00:00:00Z",
      image_url: `/api/v1/projects/${String(project.id)}/photos/900/image`,
    });
    const section = await openFinished(project.id);
    const user = userEvent.setup();

    await user.click(await section.findByRole("button", { name: "Remove photo 1" }));
    await user.click(section.getByRole("button", { name: "Remove photo" }));

    expect(await section.findByText("Photo 1 removed.")).toBeVisible();
    await waitFor(() => {
      expect(section.queryAllByRole("img")).toHaveLength(0);
    });
    expect(fake.projectPhotos).toHaveLength(0);
  });
});

describe("Finding projects", () => {
  function seedThree() {
    const owner = seedUser();
    seedOwnProject(owner.id, {
      name: "Fall dress",
      completed_on: "2026-12-05",
      sale_price_cents: 8500,
    });
    seedOwnProject(owner.id, { name: "Holiday outfit" });
    seedOwnProject(owner.id, { name: "Linen shirt", completed_on: "2026-11-20" });
  }
  const tileNames = async () =>
    within(await screen.findByRole("list", { name: "Your projects" }))
      .getAllByRole("listitem")
      .map((tile) => within(tile).getAllByRole("link")[0]?.textContent ?? "");

  it("shows a completed project's day, with the year, and its sale price", async () => {
    seedThree();
    renderRoute("/projects");

    const list = await screen.findByRole("list", { name: "Your projects" });

    expect(list).toHaveTextContent("Fall dress✓ Completed Dec. 5, 2026Sold for $85.00");
    expect(list).toHaveTextContent("Linen shirt✓ Completed Nov. 20, 2026No sale price");
    expect(list).toHaveTextContent("Holiday outfit0 patterns");
  });

  it("filters to completed or in-progress projects, and back to all", async () => {
    seedThree();
    renderRoute("/projects");
    const user = userEvent.setup();
    const show = within(await screen.findByRole("group", { name: "Show" }));

    await user.click(show.getByRole("button", { name: "Completed" }));
    await waitFor(async () => {
      expect((await tileNames()).length).toBe(2);
    });
    expect(show.getByRole("button", { name: "Completed" })).toHaveAttribute("aria-pressed", "true");
    expect((await tileNames()).join()).not.toContain("Holiday outfit");

    await user.click(show.getByRole("button", { name: "In progress" }));
    await waitFor(async () => {
      expect((await tileNames()).length).toBe(1);
    });
    expect((await tileNames())[0]).toContain("Holiday outfit");

    await user.click(show.getByRole("button", { name: "All" }));
    await waitFor(async () => {
      expect((await tileNames()).length).toBe(3);
    });
  });

  it("searches project names", async () => {
    seedThree();
    renderRoute("/projects");

    await userEvent.type(
      await screen.findByRole("searchbox", { name: "Search projects" }),
      "linen",
    );

    await waitFor(async () => {
      expect((await tileNames()).length).toBe(1);
    });
    expect((await tileNames())[0]).toContain("Linen shirt");
    expect(screen.getByText("1 project found.")).toBeInTheDocument();
  });

  it("says so when nothing matches", async () => {
    seedThree();
    renderRoute("/projects?status=completed");

    await userEvent.type(await screen.findByRole("searchbox", { name: "Search projects" }), "coat");

    expect(await screen.findByRole("heading", { name: "No projects match" })).toBeVisible();
    expect(
      screen.getByText("None of your completed projects have “coat” in the name."),
    ).toBeVisible();
  });
});
