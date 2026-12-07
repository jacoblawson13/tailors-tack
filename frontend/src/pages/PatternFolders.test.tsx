/**
 * Sprint 5 feature 1: the Pattern Library groups a pattern's files ("Fall Dress":
 * its pattern, instructions and projector file) into a pattern folder, in the
 * library, on upload, and in projects.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import {
  error,
  fake,
  seedFiled,
  seedFolder,
  seedOwnProject,
  seedPatterns,
  seedUser,
} from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

const pdf = () => new File(["%PDF-1.7 test"], "fall.pdf", { type: "application/pdf" });

/** The ✓ message the page shows after an action. */
async function findNotice(text: string) {
  const all = await screen.findAllByRole("status");
  const found = all.find((el) => el.textContent.includes(text));
  if (!found) throw new Error(`No message saying: ${text}`);
  return found;
}

/** Three files of Fall Dress in a folder, and one file on its own. */
function seedFallDress() {
  const owner = seedUser();
  seedPatterns(4, owner.id);
  const [pattern, instructions, projector, tote] = fake.patterns;
  if (!pattern || !instructions || !projector || !tote) throw new Error("not seeded");
  pattern.title = "Fall Dress - Pattern";
  instructions.title = "Fall Dress - Instructions";
  instructions.kind = "instructions";
  projector.title = "Fall Dress - Projector file";
  projector.kind = "projector_file";
  tote.title = "Free tote bag";
  const folderId = seedFolder(owner.id, "Fall Dress", [pattern.id, instructions.id, projector.id]);
  return { owner, folderId, pattern, instructions, projector, tote };
}

describe("Pattern Library", () => {
  it("names the top bar link and the page Pattern Library", async () => {
    seedUser();
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "Pattern Library", level: 1 })).toBeVisible();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Pattern Library" })).toHaveAttribute(
      "href",
      "/patterns",
    );
  });

  it("shows pattern folders with their file count and types, then files on their own", async () => {
    seedFallDress();
    renderRoute("/patterns");

    const folders = await screen.findByRole("region", { name: "Pattern folders" });
    const card = within(folders).getByRole("listitem");
    expect(within(card).getByRole("link", { name: "Fall Dress" })).toBeVisible();
    expect(within(card).getByText("Pattern folder · 3 files")).toBeVisible();
    expect(within(card).getByText("Instructions")).toBeVisible();
    expect(within(card).getByText("Projector file")).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Files on their own" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Free tote bag" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Fall Dress - Pattern" })).not.toBeInTheDocument();
  });

  it("opens a folder to show all of its files, with a way back", async () => {
    seedFallDress();
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("link", { name: "Fall Dress" }));

    expect(await screen.findByRole("heading", { name: "Fall Dress", level: 2 })).toBeVisible();
    expect(await screen.findByText("3 files in this pattern folder")).toBeVisible();
    for (const title of [
      "Fall Dress - Pattern",
      "Fall Dress - Instructions",
      "Fall Dress - Projector file",
    ]) {
      expect(screen.getByRole("link", { name: title })).toBeVisible();
    }
    expect(screen.queryByRole("link", { name: "Free tote bag" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload to this folder" })).toHaveAttribute(
      "href",
      expect.stringMatching(/\/patterns\/new\?folder=\d+$/),
    );
    await user.click(screen.getByRole("link", { name: "← Pattern Library" }));
    expect(await screen.findByRole("region", { name: "Pattern folders" })).toBeVisible();
  });

  it("finds a folder by the title of a file in it", async () => {
    seedFallDress();
    renderRoute("/patterns?q=projector");

    const folders = await screen.findByRole("region", { name: "Pattern folders" });
    expect(within(folders).getByRole("link", { name: "Fall Dress" })).toBeVisible();
  });

  it("shows no folder section when she has none, and the library as before", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    renderRoute("/patterns");

    expect(await screen.findByText("2 files in your collection")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Pattern folders" })).not.toBeInTheDocument();
  });

  it("says a folder couldn't load, and Try again loads it", async () => {
    seedFallDress();
    let fail = true;
    server.use(
      http.get("*/api/v1/pattern-groups", () => {
        if (!fail) return undefined;
        return error(500, "internal_error", "Something went wrong.");
      }),
    );
    renderRoute("/patterns");
    const user = userEvent.setup();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load your pattern folders.");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("region", { name: "Pattern folders" })).toBeVisible();
  });

  it("shows one loading message while folders and files load", async () => {
    seedFallDress();
    server.use(
      http.get("*/api/v1/pattern-groups", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute("/patterns");

    expect(await screen.findByText("Loading your library…")).toBeVisible();
  });
});

describe("Grouping files into a pattern folder", () => {
  it("groups ticked files into a new folder she names", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Pattern 2" }));
    await user.click(screen.getByRole("button", { name: "Group into pattern folder" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Group 2 files into a pattern folder",
    });
    await user.type(within(dialog).getByLabelText("New pattern folder name"), "Winter Coat");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await vi.waitFor(() => findNotice("Put 2 files in the “Winter Coat” pattern folder.")),
    ).toBeVisible();
    const folders = await screen.findByRole("region", { name: "Pattern folders" });
    expect(within(folders).getByText("Pattern folder · 2 files")).toBeVisible();
  });

  it("asks for a folder name, tied to its box", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("checkbox", { name: "Select Pattern 1" }));
    await user.click(screen.getByRole("button", { name: "Group into pattern folder" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(within(dialog).getByLabelText("New pattern folder name")).toHaveAccessibleDescription(
      /Enter a name for the pattern folder, such as Fall Dress\./,
    );
  });

  it("says when the folder name is already used (409)", async () => {
    const { tote } = seedFallDress();
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: `More for ${tote.title}` }));
    await user.click(screen.getByRole("menuitem", { name: "Move to pattern folder…" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Move “Free tote bag” to a pattern folder",
    });
    await user.click(within(dialog).getByRole("radio", { name: "New pattern folder" }));
    await user.type(within(dialog).getByLabelText("New pattern folder name"), "Fall Dress");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "You already have a pattern folder called 'Fall Dress'.",
    );
  });

  it("moves a file into a folder she has, from its ⋯ menu", async () => {
    const { tote, folderId } = seedFallDress();
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Free tote bag" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to pattern folder…" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("radio", { name: "Add to a pattern folder you have" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await vi.waitFor(() => findNotice("Put “Free tote bag” in the “Fall Dress” pattern folder.")),
    ).toBeVisible();
    expect(tote.group_id).toBe(folderId);
  });

  it("takes a file out of the folder it is in", async () => {
    const { folderId, instructions } = seedFallDress();
    renderRoute(`/patterns?folder=${String(folderId)}`);
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "More for Fall Dress - Instructions" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Remove from this folder" }));

    expect(
      await vi.waitFor(() =>
        findNotice(
          "Took “Fall Dress - Instructions” out of the pattern folder. It’s still in your library.",
        ),
      ),
    ).toBeVisible();
    expect(instructions.group_id).toBeNull();
  });
});

describe("A pattern folder's ⋯ menu", () => {
  it("renames the folder", async () => {
    seedFallDress();
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    const box = await screen.findByLabelText("Pattern folder name");
    await user.clear(box);
    await user.type(box, "Autumn Dress");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(
      await vi.waitFor(() => findNotice("Renamed the pattern folder to “Autumn Dress”.")),
    ).toBeVisible();
    expect(await screen.findByRole("link", { name: "Autumn Dress" })).toBeVisible();
  });

  it("ungroups the folder after asking, keeping its files", async () => {
    seedFallDress();
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Ungroup…" }));
    await user.click(await screen.findByRole("button", { name: "Ungroup" }));

    expect(
      await vi.waitFor(() =>
        findNotice("Ungrouped “Fall Dress”. Its files are each on their own now."),
      ),
    ).toBeVisible();
    expect(await screen.findByRole("link", { name: "Fall Dress - Pattern" })).toBeVisible();
    expect(fake.patterns.filter((p) => p.deleted_at)).toEqual([]);
  });

  it("deletes the folder's files after asking, from inside the folder", async () => {
    const { folderId } = seedFallDress();
    renderRoute(`/patterns?folder=${String(folderId)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await user.click(await screen.findByRole("button", { name: "Delete folder and files" }));

    expect(
      await vi.waitFor(() => findNotice("Moved “Fall Dress” and its 3 files to Recently Deleted.")),
    ).toBeVisible();
    expect(fake.patterns.filter((p) => p.deleted_at)).toHaveLength(3);
    expect(await screen.findByRole("link", { name: "Free tote bag" })).toBeVisible();
  });
});

describe("Uploading into a pattern folder", () => {
  it("makes a new folder, names the file after it, and says where it went", async () => {
    seedUser();
    renderRoute("/patterns/new");
    const user = userEvent.setup();

    await user.upload(await screen.findByLabelText("File"), pdf());
    await user.type(screen.getByLabelText("New pattern folder name"), "Fall Dress");
    expect(screen.getByLabelText("Title")).toHaveValue("Fall Dress - Pattern");
    await user.click(screen.getByRole("radio", { name: "Projector file" }));
    expect(screen.getByLabelText("Title")).toHaveValue("Fall Dress - Projector file");
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(
      await screen.findByText(
        /Added “Fall Dress - Projector file” to the “Fall Dress” pattern folder/,
      ),
    ).toBeVisible();
    expect(fake.folders.map((f) => f.name)).toEqual(["Fall Dress"]);
  });

  it("keeps a title she typed herself", async () => {
    seedUser();
    renderRoute("/patterns/new");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Title"), "My own title");
    await user.type(screen.getByLabelText("New pattern folder name"), "Fall Dress");

    expect(screen.getByLabelText("Title")).toHaveValue("My own title");
  });

  it("asks for the new folder's name, tied to its box", async () => {
    seedUser();
    renderRoute("/patterns/new");
    const user = userEvent.setup();

    await user.upload(await screen.findByLabelText("File"), pdf());
    await user.type(screen.getByLabelText("Title"), "Pattern pieces");
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(screen.getByLabelText("New pattern folder name")).toHaveAccessibleDescription(
      /Enter a name for the pattern folder, such as Fall Dress\./,
    );
    expect(fake.patterns).toEqual([]);
  });

  it("puts a folder name she already has (409) on the folder box", async () => {
    seedFallDress();
    renderRoute("/patterns/new");
    const user = userEvent.setup();

    await user.upload(await screen.findByLabelText("File"), pdf());
    await user.click(await screen.findByRole("radio", { name: "New pattern folder" }));
    await user.type(screen.getByLabelText("New pattern folder name"), "Fall Dress");
    await user.clear(screen.getByLabelText("Title"));
    await user.type(screen.getByLabelText("Title"), "Another file");
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByLabelText("New pattern folder name")).toHaveAccessibleDescription(
      /You already have a pattern folder called 'Fall Dress'/,
    );
  });

  it("opens from Upload to this folder with the folder picked, and goes back to it", async () => {
    const { folderId } = seedFallDress();
    renderRoute(`/patterns?folder=${String(folderId)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("link", { name: "Upload to this folder" }));
    await user.upload(await screen.findByLabelText("File"), pdf());
    expect(await screen.findByRole("combobox", { name: "Pattern folder" })).toHaveValue(
      String(folderId),
    );
    await user.click(screen.getByRole("radio", { name: "Other" }));
    await user.type(screen.getByLabelText(/name this type/i), "Fabric chart");
    expect(screen.getByLabelText("Title")).toHaveValue("Fall Dress - Fabric chart");
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByText("4 files in this pattern folder")).toBeVisible();
    expect(screen.getByRole("link", { name: "Fall Dress - Fabric chart" })).toBeVisible();
  });
});

describe("Pattern folders in projects", () => {
  it("shows a folder in a project and opens it to its files", async () => {
    const { owner, pattern, instructions, tote } = seedFallDress();
    const project = seedOwnProject(owner.id, { name: "Holiday outfit" });
    seedFiled(project.id, pattern.id, "12");
    seedFiled(project.id, instructions.id, "12");
    seedFiled(project.id, tote.id);
    renderRoute(`/projects/${String(project.id)}`);
    const user = userEvent.setup();

    const folders = await screen.findByRole("list", { name: "Pattern folders" });
    expect(within(folders).getByText("2 files · Size 12")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Files on their own" })).toBeVisible();
    await user.click(within(folders).getByRole("link", { name: /Fall Dress/ }));

    const files = await screen.findByRole("list", { name: "Files in Fall Dress" });
    expect(within(files).getByText("Fall Dress - Pattern")).toBeVisible();
    expect(within(files).getByText("Fall Dress - Instructions")).toBeVisible();
    expect(screen.queryByText("Free tote bag")).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "← Holiday outfit" }));
    expect(await screen.findByRole("list", { name: "Pattern folders" })).toBeVisible();
  });

  it("adds a whole folder from the library to a project", async () => {
    const { owner } = seedFallDress();
    const project = seedOwnProject(owner.id, { name: "Holiday outfit" });
    renderRoute(`/projects/${String(project.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Add from library" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      await within(dialog).findByRole("checkbox", {
        name: (name) => name.startsWith("Fall Dress") && !name.includes(" - "),
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(
      await vi.waitFor(() => findNotice("Added 1 pattern folder to “Holiday outfit”.")),
    ).toBeVisible();
    expect(fake.filed.filter((f) => f.active)).toHaveLength(3);
  });

  it("adds a folder to projects from its ⋯ menu in the library", async () => {
    const { owner } = seedFallDress();
    seedOwnProject(owner.id, { name: "Holiday outfit" });
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Add to projects…" }));
    const dialog = await screen.findByRole("dialog", { name: "Add “Fall Dress” to projects" });
    await user.click(await within(dialog).findByRole("checkbox", { name: "Holiday outfit" }));
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(
      await vi.waitFor(() => findNotice("Added “Fall Dress” to “Holiday outfit”.")),
    ).toBeVisible();
    expect(fake.filed.filter((f) => f.active)).toHaveLength(3);
  });

  it("counts a folder already wholly in the project (409) as added", async () => {
    const { owner, pattern, instructions, projector } = seedFallDress();
    const project = seedOwnProject(owner.id, { name: "Holiday outfit" });
    for (const file of [pattern, instructions, projector]) seedFiled(project.id, file.id);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Add to projects…" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("checkbox", { name: "Holiday outfit" }));
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(
      await vi.waitFor(() => findNotice("Added “Fall Dress” to “Holiday outfit”.")),
    ).toBeVisible();
  });

  it("takes a folder out of a project after asking, keeping its files", async () => {
    const { owner, pattern, instructions } = seedFallDress();
    const project = seedOwnProject(owner.id, { name: "Holiday outfit" });
    seedFiled(project.id, pattern.id);
    seedFiled(project.id, instructions.id);
    renderRoute(`/projects/${String(project.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Fall Dress" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove from project…" }));
    await user.click(await screen.findByRole("button", { name: "Remove" }));

    expect(await screen.findByRole("heading", { name: "This project is empty" })).toBeVisible();
    expect(fake.patterns.filter((p) => p.deleted_at)).toEqual([]);
  });
});

describe("A file in a pattern folder", () => {
  it("goes back to its folder from the file page", async () => {
    const { pattern } = seedFallDress();
    renderRoute(`/patterns/${String(pattern.id)}`);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /Fall Dress/ }));
    const ask = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(ask).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "Fall Dress", level: 2 })).toBeVisible();
  });
});
