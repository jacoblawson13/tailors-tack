import { screen, within } from "@testing-library/react";

import { seedOwnProject, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";

const sidebar = () => screen.getByRole("navigation", { name: "Your projects" });
const shown = () =>
  within(sidebar())
    .getAllByRole("link")
    .map((link) => link.textContent);

describe("Projects sidebar (folders removed, Sprint 4 item 4)", () => {
  it("lists every project once, alphabetically, with no folder arrows", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Fall 2026" });
    seedOwnProject(owner.id, { name: "coats" });
    seedOwnProject(owner.id, { name: "Aprons" });
    renderRoute("/projects");

    await within(await screen.findByRole("navigation", { name: "Your projects" })).findByRole(
      "link",
      { name: "Fall 2026" },
    );

    expect(shown()).toEqual(["All projects", "Aprons", "coats", "Fall 2026"]);
    expect(within(sidebar()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("marks the project being viewed as the current page", async () => {
    const owner = seedUser();
    seedOwnProject(owner.id, { name: "Coats" });
    const fall = seedOwnProject(owner.id, { name: "Fall 2026" });
    renderRoute(`/projects/${String(fall.id)}`);

    const link = await within(
      await screen.findByRole("navigation", { name: "Your projects" }),
    ).findByRole("link", { name: "Fall 2026" });

    expect(link).toHaveAttribute("aria-current", "page");
    expect(within(sidebar()).getByRole("link", { name: "Coats" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
