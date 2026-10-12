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

/** A clip's button on the board, found by the name she sees when hovering. */
const clipButton = (name: string) => screen.findByRole("button", { name });

/** The board spot holding a clip, which carries its position. */
async function spotOf(name: string): Promise<HTMLElement> {
  const item = (await clipButton(name)).closest("li");
  if (!item) throw new Error(`No spot for ${name}.`);
  return item;
}

/** Drag a clip by (dx, dy) pixels. */
async function drag(user: UserEvent, name: string, dx: number, dy: number) {
  const target = await clipButton(name);
  await user.pointer([
    { keys: "[MouseLeft>]", target, coords: { clientX: 100, clientY: 100 } },
    { target, coords: { clientX: 100 + dx / 2, clientY: 100 + dy / 2 } },
    { target, coords: { clientX: 100 + dx, clientY: 100 + dy } },
    { keys: "[/MouseLeft]", target, coords: { clientX: 100 + dx, clientY: 100 + dy } },
  ]);
}

const savedSpots = () =>
  (fake.boardItems.get(PATTERN) ?? []).map(({ clip_id, x, y }) => ({ clip_id, x, y }));

// A default seeded clip is half a Letter page wide and a quarter tall: 408 by 264 CSS pixels
// at printed size. A quarter-wide one is 204 by 264.
const NARROW = { width: 0.25 };

describe("Clips whiteboard", () => {
  it("draws each clip at its printed size, as a picture with its name on hover", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const button = await clipButton("Yardage, page 1");
    expect(button).toHaveAttribute("title", "Yardage, page 1");
    expect(button.firstElementChild).toHaveStyle({ width: "408px", height: "264px" });
    // The name isn't printed on the board until she opens the clip.
    expect(screen.queryByRole("heading", { name: "Yardage" })).not.toBeInTheDocument();
  });

  it("packs clips she hasn't moved into rows, oldest first", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage", ...NARROW });
    seedClip(PATTERN, { title: "Sizing chart", ...NARROW });
    seedClip(PATTERN, { title: "Notions" });
    const user = userEvent.setup();
    await openBoard(user);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "0px", top: "0px" });
    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ left: "228px", top: "0px" });
    // Too wide for what's left of the first row, so it starts the next one.
    expect(await spotOf("Notions, page 1")).toHaveStyle({ left: "0px", top: "288px" });
  });

  it("shows moved clips where she left them, and keeps them there after switching away", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 500, 420);
    const user = userEvent.setup();
    await openBoard(user);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "500px", top: "420px" });

    await user.click(screen.getByRole("button", { name: "PDF" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "500px", top: "420px" });
  });

  it("puts a new clip in an open spot, never on top of one she arranged", async () => {
    seedOwnPattern();
    const arranged = seedClip(PATTERN, { title: "Yardage", ...NARROW });
    seedClip(PATTERN, { title: "Sizing chart", ...NARROW });
    // Sitting at (10, 10), it covers the first spot, so the new clip goes just past it.
    seedBoardItem(PATTERN, arranged.id, 10, 10);
    const user = userEvent.setup();
    await openBoard(user);

    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ left: "238px", top: "0px" });
  });

  it("moves a clip she drags, saves the spot, and keeps it after switching away", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, "Yardage, page 1", 300, 150);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "300px", top: "150px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 300, y: 150 }]);
    // A drag isn't a click: the clip's options stay closed.
    expect(await clipButton("Yardage, page 1")).toHaveAttribute("aria-expanded", "false");

    await user.click(screen.getByRole("button", { name: "PDF" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "300px", top: "150px" });
  });

  it("keeps clips on the board when dragged past its top-left edge", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 40, 40);
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, "Yardage, page 1", -200, -200);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "0px", top: "0px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 0, y: 0 }]);
  });

  it("opens a clip's name, page, and options when she clicks it, without moving it", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await clipButton("Yardage, page 1"));

    const options = screen.getByRole("group", { name: "Options for Yardage" });
    expect(within(options).getByRole("heading", { name: "Yardage" })).toBeVisible();
    expect(options).toHaveTextContent("Page 1");
    expect(within(options).getByRole("button", { name: "Rename" })).toBeVisible();
    expect(within(options).getByRole("button", { name: "Delete" })).toBeVisible();
    expect(await clipButton("Yardage, page 1")).toHaveAttribute("aria-expanded", "true");
    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "0px", top: "0px" });
    expect(savedSpots()).toEqual([]);
  });

  it("opens one clip at a time", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    seedClip(PATTERN, { title: "Sizing chart" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await clipButton("Yardage, page 1"));
    await user.click(await clipButton("Sizing chart, page 1"));

    expect(screen.getByRole("group", { name: "Options for Sizing chart" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Options for Yardage" })).not.toBeInTheDocument();
  });

  it("closes a clip's options with Close, a click on empty board, a second click, or Escape", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const button = await clipButton("Yardage, page 1");
    const options = () => screen.queryByRole("group", { name: "Options for Yardage" });

    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(options()).not.toBeInTheDocument();
    expect(button).toHaveFocus();

    await user.click(button);
    await user.click(within(screen.getByRole("region", { name: "Clips" })).getByRole("list"));
    expect(options()).not.toBeInTheDocument();

    await user.click(button);
    await user.click(button);
    expect(options()).not.toBeInTheDocument();

    await user.click(button);
    await user.keyboard("{Escape}");
    expect(options()).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("draws the clip moved last on top", async () => {
    seedOwnPattern();
    const first = seedClip(PATTERN, { title: "Yardage" });
    const second = seedClip(PATTERN, { title: "Sizing chart" });
    seedBoardItem(PATTERN, first.id, 0, 0);
    seedBoardItem(PATTERN, second.id, 100, 100);
    const user = userEvent.setup();
    await openBoard(user);
    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ zIndex: "2" });

    await drag(user, "Yardage, page 1", 50, 50);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ zIndex: "2" });
    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ zIndex: "1" });
  });

  it("lets her move a clip and open its options with the keyboard", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const button = await clipButton("Yardage, page 1");
    expect(button).toHaveAccessibleDescription(expect.stringContaining("use the arrow keys"));
    await user.tab();
    while (document.activeElement !== button) await user.tab();
    await user.keyboard("{ArrowRight}{Shift>}{ArrowDown}{/Shift}");

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "16px", top: "64px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 16, y: 64 }]);
    expect(await clipButton("Yardage, page 1")).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("group", { name: "Options for Yardage" })).toBeVisible();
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

    await drag(user, "Yardage, page 1", 300, 150);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That move wasn’t saved. The server failed.",
    );
    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "40px", top: "40px" });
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

    expect(await clipButton("Yardage, page 1")).toBeVisible();
  });
});
