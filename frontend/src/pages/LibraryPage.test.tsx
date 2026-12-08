import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { fakePdf } from "../test/fakePdf";
import { error, fake, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

/** Delete now lives in each file's ⋯ menu. */
async function openDelete(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(await screen.findByRole("button", { name: `More for ${title}` }));
  await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
}

describe("Library page", () => {
  it("uses a wider shared workspace without losing mobile gutters", async () => {
    seedUser();
    renderRoute("/patterns");

    const navigation = await screen.findByRole("navigation", { name: "Main" });
    const main = screen.getByRole("main");
    expect(navigation).toHaveClass("max-w-[100rem]", "sm:px-6", "xl:px-8");
    expect(main).toHaveClass("max-w-[100rem]", "px-4", "sm:px-6", "xl:px-8");
  });

  it("puts search in a distinct compact surface under the library header", async () => {
    seedUser();
    renderRoute("/patterns");
    const heading = await screen.findByRole("heading", { name: "Pattern Library" });
    expect(heading).toHaveClass("text-2xl");
    expect(screen.getByRole("search")).toHaveClass("flex", "flex-1");
    expect(screen.getByRole("search").parentElement).toContainElement(
      screen.getByRole("navigation", { name: "Library view" }),
    );
  });

  it("arranges library items into space-efficient cards on very wide screens", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    renderRoute("/patterns");

    const rows = await screen.findAllByRole("listitem");
    const libraryRows = rows.filter((row) => row.classList.contains("2xl:rounded-card"));
    expect(libraryRows).toHaveLength(2);
    const library = libraryRows[0]?.parentElement;
    expect(library).toHaveClass("grid", "sm:grid-cols-2", "2xl:grid-cols-3");
  });

  it("offers explicit Library, Projects and Upload destinations in the main menu", async () => {
    seedUser();
    renderRoute("/patterns");

    const main = await screen.findByRole("navigation", { name: "Main" });
    await within(main).findByRole("link", { name: "Projects" });
    expect(
      within(main)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Tailor’s Tack", "Pattern Library", "Projects", "Upload"]);
    expect(within(main).getByRole("link", { name: "Pattern Library" })).toHaveAttribute(
      "href",
      "/patterns",
    );
    expect(within(main).getByRole("link", { name: "Pattern Library" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("draws each pattern's first page as its icon", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    const { container } = renderRoute("/patterns");

    await screen.findByRole("link", { name: "Pattern 1" });
    await vi.waitFor(() => {
      const previews = Array.from(container.querySelectorAll("li canvas"));
      expect(previews).toHaveLength(2);
      for (const preview of previews) expect(preview).toBeVisible();
    });
    expect(fakePdf.opened).toBe(2);
  });

  it("keeps the plain pattern icon when a PDF can't be drawn", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    fakePdf.failToOpen = true;
    const { container } = renderRoute("/patterns");

    await screen.findByRole("link", { name: "Pattern 1" });
    await vi.waitFor(() => {
      expect(fakePdf.opened).toBe(1);
    });
    expect(container.querySelector("li canvas")).not.toBeVisible();
    expect(container.querySelector("li svg")).toBeInTheDocument();
  });

  it("shows a loading message while patterns load", async () => {
    seedUser();
    server.use(
      http.get("*/api/v1/patterns", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute("/patterns");

    await screen.findByRole("heading", { name: "Pattern Library" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading your library…");
  });

  it("shows an empty state with a way to add the first pattern", async () => {
    seedUser();
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "Your library is empty" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Upload your first file" })).toHaveAttribute(
      "href",
      "/patterns/new",
    );
  });

  it("lists her patterns, newest first, with designer, size, and date", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    renderRoute("/patterns");

    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => within(li).getByRole("heading").textContent)).toEqual([
      "Pattern 2",
      "Pattern 1",
    ]);
    const [newest, oldest] = items as [HTMLElement, HTMLElement];
    expect(within(newest).getByText("Designer not listed")).toBeVisible();
    expect(within(oldest).getByText("by Elliott Makes")).toBeVisible();
    expect(within(oldest).getByText(/2\.0 MB · Added/)).toBeVisible();
    expect(screen.getByText("2 files in your collection")).toBeVisible();
  });

  it("shows saved Designer Tags on each pattern", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (pattern) pattern.designer_tags = ["Bridal", "Made by Me"];
    renderRoute("/patterns");

    const tags = await screen.findByRole("list", { name: "Designer Tags" });
    expect(within(tags).getByText("Bridal")).toBeVisible();
    expect(within(tags).getByText("Made by Me")).toBeVisible();
  });

  it("opens a pattern when she selects its title", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns");

    await user.click(await screen.findByRole("link", { name: "Pattern 1" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1", level: 1 })).toBeVisible();
    expect(await screen.findAllByRole("figure")).toHaveLength(3);
  });

  it("never shows another user's patterns", async () => {
    const other = seedUser({ signedIn: false, username: "someone_else" });
    seedPatterns(3, other.id);
    seedUser({ username: "sarah_sews" });
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "Your library is empty" })).toBeVisible();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("shows an error with a retry that works", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns", () => {
        if (fail) return error(500, "server_error", "The server failed.");
        return undefined; // fall through to the default handler
      }),
    );
    const user = userEvent.setup();
    renderRoute("/patterns");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load your library. The server failed.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("pages through more than 25 patterns", async () => {
    const owner = seedUser();
    seedPatterns(27, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns");

    expect(await screen.findByText("Page 1 of 2")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(25);
    expect(screen.queryByRole("link", { name: "Previous page" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Next page" }));

    expect(await screen.findByText("Page 2 of 2")).toBeVisible();
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();

    await user.click(screen.getByRole("link", { name: "Previous page" }));
    expect(await screen.findByText("Page 1 of 2")).toBeVisible();
  });

  it("offers a way back when the page number is past the end", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute("/patterns?page=9");

    expect(await screen.findByText(/There are no files on page 9/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Go to the first page" })).toBeVisible();
  });

  it("sends her to sign in if her session ended elsewhere", async () => {
    // /users/me still says signed in (cached), but the server has revoked the
    // session, e.g. she signed out on her laptop.
    seedUser();
    server.use(
      http.get("*/api/v1/patterns", () =>
        error(401, "not_authenticated", "Your session has ended. Please sign in again."),
      ),
    );
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});

describe("Deleting a pattern from the library", () => {
  it("links to Recently Deleted", async () => {
    seedUser();
    renderRoute("/patterns");

    expect(await screen.findByRole("link", { name: "Recently Deleted" })).toHaveAttribute(
      "href",
      "/patterns/deleted",
    );
  });

  it("asks first, and Cancel keeps the pattern and returns focus to its ⋯ button", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns");

    await openDelete(user, "Pattern 1");
    const question = screen.getByRole("group", {
      name: "Move “Pattern 1” to Recently Deleted? Its clips go with it. You can restore it for 30 days.",
    });
    expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(within(question).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More for Pattern 1" })).toHaveFocus();
    expect(fake.patterns[0]?.deleted_at).toBeNull();
  });

  it("closes the question with Escape", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns");

    await openDelete(user, "Pattern 1");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More for Pattern 1" })).toHaveFocus();
  });

  it("moves the pattern to Recently Deleted and says so", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns");

    await openDelete(user, "Pattern 2");
    await user.click(screen.getByRole("button", { name: "Delete file" }));

    const message = await screen.findByRole("status");
    expect(message).toHaveTextContent(
      "Moved “Pattern 2” to Recently Deleted. You can restore it for 30 days.",
    );
    expect(message).toHaveFocus();
    expect(within(message).getByRole("link", { name: "Recently Deleted" })).toBeVisible();
    expect(await screen.findByText("1 file in your collection")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Pattern 2" })).not.toBeInTheDocument();
  });

  it("shows why a delete failed and keeps the pattern", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    server.use(
      http.delete("*/api/v1/patterns/:id", () =>
        error(500, "internal_error", "Something went wrong on our side."),
      ),
    );
    const user = userEvent.setup();
    renderRoute("/patterns");

    await openDelete(user, "Pattern 1");
    await user.click(screen.getByRole("button", { name: "Delete file" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side.");
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete file" })).toBeEnabled();
  });
});

describe("Adding a pattern to projects from the library (SCRUM-26)", () => {
  it("right-click opens the pattern's menu, and Add to projects files it", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const sewing = seedOwnProject(owner.id, { name: "Sewing" });
    renderRoute("/patterns");
    const user = userEvent.setup();

    const row = (await screen.findByRole("link", { name: "Pattern 1" })).closest("li");
    if (!row) throw new Error("No row");
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    await user.click(screen.getByRole("menuitem", { name: "Add to projects…" }));
    const dialog = screen.getByRole("dialog", { name: "Assign “Pattern 1” to projects" });
    await user.click(await within(dialog).findByRole("checkbox", { name: "Sewing" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/“Pattern 1” added to “Sewing”\./)).toBeVisible();
    expect(screen.getByRole("link", { name: "See your projects" })).toHaveAttribute(
      "href",
      "/projects",
    );
    expect(fake.filed.map((f) => f.project_id)).toEqual([sewing.id]);
  });

  it("offers the same menu from the ⋯ button for touch and keyboard", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));

    expect(
      within(screen.getByRole("menu", { name: "Pattern 1" }))
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Open", "Print", "Add to projects…", "Move to pattern folder…", "Delete…"]);
  });

  it("asks whether to include drawings when printing from a file's ⋯ menu", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (!pattern) throw new Error("No pattern");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Print" }));

    const dialog = screen.getByRole("dialog", { name: "Print “Pattern 1”" });
    expect(within(dialog).getByText("Would you like your drawings included?")).toBeVisible();
    expect(within(dialog).getByText("Notes are not printed.")).toBeVisible();
    // Nothing opens until she answers.
    expect(open).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Print with drawings" }));

    expect(open).toHaveBeenCalledWith(
      `/api/v1/patterns/${String(pattern.id)}/file?drawings=true`,
      "_blank",
      "noopener",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    open.mockRestore();
  });

  it("prints the file as it came when she leaves the drawings out", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (!pattern) throw new Error("No pattern");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderRoute("/patterns");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "More for Pattern 1" }));
    await user.click(screen.getByRole("menuitem", { name: "Print" }));
    await user.click(screen.getByRole("button", { name: "Print without drawings" }));

    expect(open).toHaveBeenCalledWith(
      `/api/v1/patterns/${String(pattern.id)}/file`,
      "_blank",
      "noopener",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    open.mockRestore();
  });

  it("prints nothing when she cancels the print question, by button or Escape", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderRoute("/patterns");
    const user = userEvent.setup();
    const more = await screen.findByRole("button", { name: "More for Pattern 1" });

    await user.click(more);
    await user.click(screen.getByRole("menuitem", { name: "Print" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(more);
    await user.click(screen.getByRole("menuitem", { name: "Print" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("names the library's main view Files, beside All clips", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute("/patterns");
    const views = await screen.findByRole("navigation", { name: "Library view" });
    expect(within(views).getByRole("link", { name: "Files" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(views).queryByRole("link", { name: "Patterns" })).not.toBeInTheDocument();
  });
});
