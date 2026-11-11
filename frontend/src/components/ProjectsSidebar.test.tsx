import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { seedOwnProject, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";

function seedTree() {
  const owner = seedUser();
  const fall = seedOwnProject(owner.id, { name: "Fall 2026" });
  const test = seedOwnProject(owner.id, { name: "Test", parent_id: fall.id });
  const test2 = seedOwnProject(owner.id, { name: "test2", parent_id: test.id });
  seedOwnProject(owner.id, { name: "Coats" });
  return { fall, test, test2 };
}

const tree = () => screen.getByRole("navigation", { name: "Project folders" });
const shown = () =>
  within(tree())
    .getAllByRole("link")
    .map((link) => link.textContent);

describe("Folder tree with collapse arrows", () => {
  it("starts with parent folders folded, showing only the top level", async () => {
    seedTree();
    renderRoute("/projects");
    await within(await screen.findByRole("navigation", { name: "Project folders" })).findByRole(
      "link",
      { name: "Coats" },
    );
    expect(shown()).toEqual(["Projects", "Coats", "Fall 2026"]);
    expect(within(tree()).getByRole("button", { name: "Folders in Fall 2026" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // A folder with nothing inside has no arrow.
    expect(
      within(tree()).queryByRole("button", { name: "Folders in Coats" }),
    ).not.toBeInTheDocument();
  });

  it("opens and closes one level at a time", async () => {
    seedTree();
    renderRoute("/projects");
    const user = userEvent.setup();
    const fall = await within(
      await screen.findByRole("navigation", { name: "Project folders" }),
    ).findByRole("button", { name: "Folders in Fall 2026" });

    await user.click(fall);
    expect(fall).toHaveAttribute("aria-expanded", "true");
    expect(shown()).toEqual(["Projects", "Coats", "Fall 2026", "Test"]);

    await user.click(within(tree()).getByRole("button", { name: "Folders in Test" }));
    expect(shown()).toEqual(["Projects", "Coats", "Fall 2026", "Test", "test2"]);

    // Folding the outer folder hides everything inside it.
    await user.click(fall);
    expect(shown()).toEqual(["Projects", "Coats", "Fall 2026"]);
  });

  it("opens the folders above the one being viewed", async () => {
    const { test2 } = seedTree();
    renderRoute(`/projects/${String(test2.id)}`);
    const link = await within(
      await screen.findByRole("navigation", { name: "Project folders" }),
    ).findByRole("link", { name: "test2" });
    expect(link).toHaveAttribute("aria-current", "page");
    expect(shown()).toEqual(["Projects", "Coats", "Fall 2026", "Test", "test2"]);
  });
});
