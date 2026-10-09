import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

describe("Library page", () => {
  it("shows a loading message while patterns load", async () => {
    seedUser();
    server.use(
      http.get("*/api/v1/patterns", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute("/patterns");

    await screen.findByRole("heading", { name: "My patterns" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading your patterns…");
  });

  it("shows an empty state with a way to add the first pattern", async () => {
    seedUser();
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "No patterns yet" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Add your first pattern" })).toHaveAttribute(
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
    expect(screen.getByText("2 patterns")).toBeVisible();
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

    expect(await screen.findByRole("heading", { name: "No patterns yet" })).toBeVisible();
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
    expect(alert).toHaveTextContent("We couldn’t load your patterns. The server failed.");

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

    expect(await screen.findByText(/There are no patterns on page 9/)).toBeVisible();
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
