import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { formatDaysLeft } from "../lib/format";
import { error, fake, seedDeletedPattern, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

const rowFor = async (title: string) =>
  (await screen.findByRole("heading", { name: title })).closest("li") as HTMLElement;

describe("Recently Deleted page", () => {
  it("shows a loading message while it loads", async () => {
    seedUser();
    server.use(
      http.get("*/api/v1/patterns", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute("/patterns/deleted");

    await screen.findByRole("heading", { name: "Recently Deleted" });
    expect(screen.getByText("Loading Recently Deleted…")).toHaveAttribute("role", "status");
  });

  it("says when there is nothing in it", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    renderRoute("/patterns/deleted");

    expect(
      await screen.findByRole("heading", { name: "Nothing in Recently Deleted" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to my patterns" })).toHaveAttribute(
      "href",
      "/patterns",
    );
  });

  it("shows an error with a retry that works", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Chloe");
    let failures = 1;
    server.use(
      http.get("*/api/v1/patterns", () => {
        if (failures-- > 0) return error(500, "internal_error", "Something went wrong.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn’t load Recently Deleted. Something went wrong.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Chloe" })).toBeVisible();
  });

  it("lists her deleted patterns, newest deletion first, with the days left", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Older", 12);
    seedDeletedPattern(owner.id, "Newer", 0);
    seedDeletedPattern(owner.id, "Expired", 30);
    seedPatterns(1, owner.id);
    renderRoute("/patterns/deleted");

    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => within(li).getByRole("heading").textContent)).toEqual([
      "Newer",
      "Older",
    ]);
    expect(within(items[0] as HTMLElement).getByText(/30 days left/)).toBeVisible();
    expect(within(items[1] as HTMLElement).getByText(/Deleted .* · 18 days left/)).toBeVisible();
    expect(screen.getByText("2 patterns")).toBeVisible();
  });

  it("restores a pattern to her library", async () => {
    const owner = seedUser();
    const chloe = seedDeletedPattern(owner.id, "Chloe");
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Restore Chloe" }));

    const message = await screen.findByRole("status");
    expect(message).toHaveTextContent("Restored “Chloe” to your library.");
    expect(message).toHaveFocus();
    expect(within(message).getByRole("link", { name: "“Chloe”" })).toHaveAttribute(
      "href",
      `/patterns/${String(chloe.id)}`,
    );
    expect(
      await screen.findByRole("heading", { name: "Nothing in Recently Deleted" }),
    ).toBeVisible();

    await user.click(screen.getByRole("link", { name: "Back to my patterns" }));
    expect(await screen.findByRole("heading", { name: "Chloe" })).toBeVisible();
  });

  it("asks for a new title when the old one is taken, and checks it", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Pattern 1");
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Restore Pattern 1" }));
    const form = await screen.findByRole("form", {
      name: "Restore Pattern 1 with a new title",
    });
    const field = within(form).getByLabelText("New title");
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Pattern 1");
    expect(field).not.toBeInvalid();

    // Blank is refused before anything is sent.
    await user.clear(field);
    await user.click(within(form).getByRole("button", { name: "Restore" }));
    expect(field).toHaveAccessibleDescription(expect.stringContaining("Enter a title."));
    expect(field).toHaveFocus();

    await user.type(field, "Pattern 1 (old)");
    await user.click(within(form).getByRole("button", { name: "Restore" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Restored “Pattern 1 (old)” to your library.",
    );
    expect(fake.patterns.map((p) => p.title).sort()).toEqual(["Pattern 1", "Pattern 1 (old)"]);
  });

  it("shows the server's message on the field when the new title is taken too", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Pattern 1");
    seedPatterns(2, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Restore Pattern 1" }));
    const field = await screen.findByLabelText("New title");
    await user.clear(field);
    await user.type(field, "Pattern 2");
    await user.click(screen.getByRole("button", { name: "Restore" }));

    await vi.waitFor(() => {
      expect(field).toHaveAccessibleDescription(
        expect.stringContaining(
          "You already have a pattern called 'Pattern 2'. Choose a different title to restore this one.",
        ),
      );
    });
    expect(field).toHaveFocus();
  });

  it("cancels the new title and keeps the pattern in Recently Deleted", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Pattern 1");
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Restore Pattern 1" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Pattern 1 forever" })).toHaveFocus();
  });

  it("shows why a restore failed", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Chloe");
    server.use(
      http.post("*/api/v1/patterns/:id/restore", () =>
        error(409, "pattern_not_deleted", "Pattern 1 is in your library, not in Recently Deleted."),
      ),
    );
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Restore Chloe" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Pattern 1 is in your library, not in Recently Deleted.",
    );
    expect(screen.getByRole("heading", { name: "Chloe" })).toBeVisible();
  });

  it("deletes a pattern forever after asking", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Chloe");
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Delete Chloe forever" }));
    const question = screen.getByRole("group", {
      name: "Delete “Chloe” forever? Its file and clips will be gone, and this can’t be undone.",
    });
    expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(question).getByRole("button", { name: "Delete forever" }));

    const message = await screen.findByRole("status");
    expect(message).toHaveTextContent("Deleted “Chloe” forever.");
    expect(message).toHaveFocus();
    expect(fake.patterns).toEqual([]);
  });

  it("keeps the pattern when she cancels Delete forever", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Chloe");
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Delete Chloe forever" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("button", { name: "Delete Chloe forever" })).toHaveFocus();
    expect(fake.patterns).toHaveLength(1);
  });

  it("shows why Delete forever failed", async () => {
    const owner = seedUser();
    seedDeletedPattern(owner.id, "Chloe");
    server.use(
      http.post("*/api/v1/patterns/:id/delete-forever", () =>
        error(404, "pattern_not_found", "Pattern 1 does not exist."),
      ),
    );
    const user = userEvent.setup();
    renderRoute("/patterns/deleted");

    await user.click(await screen.findByRole("button", { name: "Delete Chloe forever" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Pattern 1 does not exist.");
    expect(await rowFor("Chloe")).toBeVisible();
  });
});

describe("formatDaysLeft", () => {
  const now = Date.UTC(2026, 9, 13, 12);
  const inDays = (days: number) => new Date(now + days * 24 * 60 * 60 * 1000).toISOString();

  it("rounds part of a day up", () => {
    expect(formatDaysLeft(inDays(17.2), now)).toBe("18 days left");
  });

  it("says 1 day for the last day, and never less", () => {
    expect(formatDaysLeft(inDays(0.5), now)).toBe("1 day left");
    expect(formatDaysLeft(inDays(-1), now)).toBe("1 day left");
  });
});
