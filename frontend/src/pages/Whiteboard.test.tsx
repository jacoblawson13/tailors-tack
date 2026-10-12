import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, seedBoardItem, seedClip, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;

function seedOwnPattern(): void {
  seedPatterns(1, seedUser().id);
}

async function openBoard(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN)}`);
  await user.click(await screen.findByRole("button", { name: "Clips" }));
}

/** The card for a clip, found by its title as she sees it. */
async function card(title: string): Promise<HTMLElement> {
  const heading = await screen.findByRole("heading", { name: title });
  const item = heading.closest("li");
  if (!item) throw new Error(`No card for ${title}.`);
  return item;
}

/** Drag a card by its picture, by (dx, dy) pixels. */
async function drag(user: UserEvent, item: HTMLElement, dx: number, dy: number) {
  const picture = within(item).getByRole("img");
  await user.pointer([
    { keys: "[MouseLeft>]", target: picture, coords: { clientX: 100, clientY: 100 } },
    { target: picture, coords: { clientX: 100 + dx / 2, clientY: 100 + dy / 2 } },
    { target: picture, coords: { clientX: 100 + dx, clientY: 100 + dy } },
    { keys: "[/MouseLeft]", target: picture, coords: { clientX: 100 + dx, clientY: 100 + dy } },
  ]);
}

const savedSpots = () =>
  (fake.boardItems.get(PATTERN) ?? []).map(({ clip_id, x, y }) => ({ clip_id, x, y }));

describe("Clips whiteboard", () => {
  it("lays out clips she hasn't moved in a grid, oldest first", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    seedClip(PATTERN, { title: "Sizing chart" });
    const user = userEvent.setup();
    await openBoard(user);

    expect(await card("Yardage")).toHaveStyle({ left: "0px", top: "0px" });
    expect(await card("Sizing chart")).toHaveStyle({ left: "248px", top: "0px" });
  });

  it("shows moved clips where she left them, and keeps them there after switching away", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 500, 420);
    const user = userEvent.setup();
    await openBoard(user);

    expect(await card("Yardage")).toHaveStyle({ left: "500px", top: "420px" });

    await user.click(screen.getByRole("button", { name: "PDF" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));

    expect(await card("Yardage")).toHaveStyle({ left: "500px", top: "420px" });
  });

  it("puts a new clip in an open spot, never on top of one she arranged", async () => {
    seedOwnPattern();
    const arranged = seedClip(PATTERN, { title: "Yardage" });
    seedClip(PATTERN, { title: "Sizing chart" });
    // Sitting at (10, 10), it overlaps the first two grid spots, so the new clip takes the third.
    seedBoardItem(PATTERN, arranged.id, 10, 10);
    const user = userEvent.setup();
    await openBoard(user);

    expect(await card("Sizing chart")).toHaveStyle({ left: "496px", top: "0px" });
  });

  it("moves a clip she drags, saves the spot, and keeps it after switching away", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, await card("Yardage"), 300, 150);

    expect(await card("Yardage")).toHaveStyle({ left: "300px", top: "150px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 300, y: 150 }]);

    await user.click(screen.getByRole("button", { name: "PDF" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    expect(await card("Yardage")).toHaveStyle({ left: "300px", top: "150px" });
  });

  it("keeps clips on the board when dragged past its top-left edge", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 40, 40);
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, await card("Yardage"), -200, -200);

    expect(await card("Yardage")).toHaveStyle({ left: "0px", top: "0px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 0, y: 0 }]);
  });

  it("doesn't move a clip she only clicks", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(within(await card("Yardage")).getByRole("img"));

    expect(await card("Yardage")).toHaveStyle({ left: "0px", top: "0px" });
    expect(savedSpots()).toEqual([]);
  });

  it("draws the clip moved last on top", async () => {
    seedOwnPattern();
    const first = seedClip(PATTERN, { title: "Yardage" });
    const second = seedClip(PATTERN, { title: "Sizing chart" });
    seedBoardItem(PATTERN, first.id, 0, 0);
    seedBoardItem(PATTERN, second.id, 100, 100);
    const user = userEvent.setup();
    await openBoard(user);
    expect(await card("Sizing chart")).toHaveStyle({ zIndex: "2" });

    await drag(user, await card("Yardage"), 50, 50);

    expect(await card("Yardage")).toHaveStyle({ zIndex: "2" });
    expect(await card("Sizing chart")).toHaveStyle({ zIndex: "1" });
  });

  it("lets her move a clip with the keyboard", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const move = within(await card("Yardage")).getByRole("button", { name: "Move Yardage" });
    expect(move).toHaveAccessibleDescription(expect.stringContaining("use the arrow keys"));
    move.focus();
    await user.keyboard("{ArrowRight}{Shift>}{ArrowDown}{/Shift}");

    expect(await card("Yardage")).toHaveStyle({ left: "16px", top: "64px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 16, y: 64 }]);
    expect(screen.getByRole("button", { name: "Move Yardage" })).toHaveFocus();
  });

  it("puts the clip back and says so when a move isn't saved", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 40, 40);
    server.use(
      http.put("*/api/v1/patterns/:id/whiteboards/:boardId/items/:clipId", () =>
        error(500, "server_error", "The server failed."),
      ),
    );
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, await card("Yardage"), 300, 150);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That move wasn’t saved. The server failed.",
    );
    expect(await card("Yardage")).toHaveStyle({ left: "40px", top: "40px" });
  });

  it("shows an error with a retry that works when the board fails to load", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id/whiteboards/:boardId", () => {
        if (fail) return error(500, "server_error", "The server failed.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    await openBoard(user);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load the clips. The server failed.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Yardage" })).toBeVisible();
  });
});
