import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http } from "msw";

import {
  error,
  fake,
  seedBoardItem,
  seedClip,
  seedClipOnBoard,
  seedPatterns,
  seedUser,
} from "../test/handlers";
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
  await user.click(screen.getByRole("button", { name: "Whiteboard" }));
}

/** A clip's button on the board, found by the name she sees when hovering. */
const clipButton = (name: string) => screen.findByRole("button", { name });

/** The board spot holding a clip, which carries its position. */
async function spotOf(name: string): Promise<HTMLElement> {
  const item = (await clipButton(name)).closest("li");
  if (!item) throw new Error(`No spot for ${name}.`);
  return item;
}

/** A sidebar clip's "Add to board" button. */
const addButton = (title: string) => screen.findByRole("button", { name: `Add ${title} to board` });

/** The size a clip's picture is drawn at. */
async function pictureOf(name: string): Promise<Element | null> {
  return (await clipButton(name)).firstElementChild;
}

/** Drag a clip's corner handle by (dx, dy) pixels. */
async function dragCorner(user: UserEvent, name: string, dx: number, dy: number) {
  const target = within(await spotOf(name)).getByTitle("Drag to resize");
  await user.pointer([
    { keys: "[MouseLeft>]", target, coords: { clientX: 100, clientY: 100 } },
    { target, coords: { clientX: 100 + dx / 2, clientY: 100 + dy / 2 } },
    { target, coords: { clientX: 100 + dx, clientY: 100 + dy } },
    { keys: "[/MouseLeft]", target, coords: { clientX: 100 + dx, clientY: 100 + dy } },
  ]);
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
const savedSizes = () =>
  (fake.boardItems.get(PATTERN) ?? []).map(({ clip_id, x, y, width }) => ({
    clip_id,
    x,
    y,
    width,
  }));

// A default seeded clip is half a Letter page wide and a quarter tall: 408 by 264 CSS pixels
// at printed size. A quarter-wide one is 204 by 264.
const NARROW = { width: 0.25 };

describe("Clips whiteboard", () => {
  it("draws each clip at its printed size, as a picture with its name on hover", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const button = await clipButton("Yardage, page 1");
    expect(button).toHaveAttribute("title", "Yardage, page 1");
    expect(button.firstElementChild).toHaveStyle({ width: "408px", height: "264px" });
    // The name isn't printed on the board until she opens the clip.
    expect(screen.queryByRole("heading", { name: "Yardage" })).not.toBeInTheDocument();
  });

  it("keeps new clips in the sidebar until she puts them on the board", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    expect(await addButton("Yardage")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Yardage, page 1" })).not.toBeInTheDocument();
    expect(screen.getByText(/Your board is empty/)).toBeVisible();
    expect(screen.getByText(/1 not on the board yet/)).toBeVisible();
  });

  it("puts clips added with the button into rows, oldest first, and marks them On board", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage", ...NARROW });
    seedClip(PATTERN, { title: "Sizing chart", ...NARROW });
    seedClip(PATTERN, { title: "Notions" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await addButton("Yardage"));
    await user.click(await addButton("Sizing chart"));
    await user.click(await addButton("Notions"));

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "0px", top: "0px" });
    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ left: "228px", top: "0px" });
    // Too wide for what's left of the first row, so it starts the next one.
    expect(await spotOf("Notions, page 1")).toHaveStyle({ left: "0px", top: "288px" });
    const list = screen.getByRole("list", { name: "Saved clips" });
    expect(within(list).getAllByText("✓ On board")).toHaveLength(3);
    expect(within(list).queryByRole("button", { name: /^Add / })).not.toBeInTheDocument();
    expect(screen.getByText("Every clip is on the board.")).toBeVisible();
  });

  it("shows moved clips where she left them, and keeps them there after switching away", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 500, 420);
    const user = userEvent.setup();
    await openBoard(user);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "500px", top: "420px" });

    await user.click(screen.getByRole("button", { name: "File" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "500px", top: "420px" });
  });

  it("adds a clip in an open spot, never on top of one she arranged", async () => {
    seedOwnPattern();
    const arranged = seedClip(PATTERN, { title: "Yardage", ...NARROW });
    seedClip(PATTERN, { title: "Sizing chart", ...NARROW });
    // Sitting at (10, 10), it covers the first spot, so the new clip goes just past it.
    seedBoardItem(PATTERN, arranged.id, 10, 10);
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await addButton("Sizing chart"));

    expect(await spotOf("Sizing chart, page 1")).toHaveStyle({ left: "238px", top: "0px" });
  });

  it("moves a clip she drags, saves the spot, and keeps it after switching away", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, "Yardage, page 1", 300, 150);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "300px", top: "150px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 300, y: 150 }]);
    // A drag isn't a click: the clip's options stay closed.
    expect(await clipButton("Yardage, page 1")).toHaveAttribute("aria-expanded", "false");

    await user.click(screen.getByRole("button", { name: "File" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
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
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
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
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 0, y: 0 }]);
  });

  it("opens one clip at a time", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    seedClipOnBoard(PATTERN, { title: "Sizing chart" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await clipButton("Yardage, page 1"));
    await user.click(await clipButton("Sizing chart, page 1"));

    expect(screen.getByRole("group", { name: "Options for Sizing chart" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Options for Yardage" })).not.toBeInTheDocument();
  });

  it("closes a clip's options with Close, a click on empty board, a second click, or Escape", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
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

  it("resizes a clip by its corner, keeping its shape, and keeps the size after switching away", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await clipButton("Yardage, page 1"));
    // Half again as wide; the height follows, so the picture isn't stretched.
    await dragCorner(user, "Yardage, page 1", 204, 0);

    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "612px", height: "396px" });
    // Resizing a clip she never moved saves it where it was.
    expect(savedSizes()).toEqual([{ clip_id: clip.id, x: 0, y: 0, width: 612 }]);

    await user.click(screen.getByRole("button", { name: "File" }));
    await user.click(await screen.findByRole("button", { name: "Clips" }));
    await user.click(screen.getByRole("button", { name: "Whiteboard" }));
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "612px", height: "396px" });
  });

  it("only resizes while the button is held, even if the browser missed the release", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    await user.click(await clipButton("Yardage, page 1"));
    const corner = within(await spotOf("Yardage, page 1")).getByTitle("Drag to resize");

    // She presses the corner and lets go somewhere the corner never hears about.
    await user.pointer([
      { keys: "[MouseLeft>]", target: corner, coords: { clientX: 100, clientY: 100 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 100, clientY: 100 } },
    ]);
    // Then the pointer just passes over the corner, with no button down.
    await user.pointer([
      { target: corner, coords: { clientX: 300, clientY: 300 } },
      { target: corner, coords: { clientX: 400, clientY: 400 } },
    ]);

    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "408px", height: "264px" });
    expect(savedSizes()).toEqual([{ clip_id: clip.id, x: 0, y: 0, width: null }]);
  });

  it("only moves a clip while the button is held, even if the browser missed the release", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const target = await clipButton("Yardage, page 1");

    await user.pointer([
      { keys: "[MouseLeft>]", target, coords: { clientX: 100, clientY: 100 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 100, clientY: 100 } },
    ]);
    await user.pointer([{ target, coords: { clientX: 300, clientY: 250 } }]);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "0px", top: "0px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 0, y: 0 }]);
  });

  it("keeps a clip where she dropped it when the browser misses the release", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const target = await clipButton("Yardage, page 1");

    // She drags the clip, and lets go somewhere the clip never hears about.
    await user.pointer([
      { keys: "[MouseLeft>]", target, coords: { clientX: 100, clientY: 100 } },
      { target, coords: { clientX: 200, clientY: 150 } },
      { target, coords: { clientX: 300, clientY: 250 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 300, clientY: 250 } },
    ]);
    // The pointer then moves on with no button down.
    await user.pointer([{ target, coords: { clientX: 500, clientY: 400 } }]);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "200px", top: "150px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 200, y: 150 }]);
  });

  it("keeps a clip where she dropped it when the browser drops the capture before the release", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const target = await clipButton("Yardage, page 1");

    await user.pointer([
      { keys: "[MouseLeft>]", target, coords: { clientX: 100, clientY: 100 } },
      { target, coords: { clientX: 300, clientY: 250 } },
    ]);
    fireEvent.lostPointerCapture(target);
    await user.pointer([{ keys: "[/MouseLeft]", target, coords: { clientX: 300, clientY: 250 } }]);

    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "200px", top: "150px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 200, y: 150 }]);
    // Letting go after a drag still isn't a click.
    expect(target).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps a clip at the size she pulled it to when the browser misses the release", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    await user.click(await clipButton("Yardage, page 1"));
    const corner = within(await spotOf("Yardage, page 1")).getByTitle("Drag to resize");

    await user.pointer([
      { keys: "[MouseLeft>]", target: corner, coords: { clientX: 100, clientY: 100 } },
      { target: corner, coords: { clientX: 304, clientY: 100 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 304, clientY: 100 } },
    ]);
    await user.pointer([{ target: corner, coords: { clientX: 500, clientY: 500 } }]);

    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "612px", height: "396px" });
    expect(savedSizes()).toEqual([{ clip_id: clip.id, x: 0, y: 0, width: 612 }]);
  });

  it("never flashes back to the old size or spot when she lets go", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    await user.click(await clipButton("Yardage, page 1"));
    const spot = await spotOf("Yardage, page 1");
    const picture = await pictureOf("Yardage, page 1");
    if (!picture) throw new Error("No picture.");
    // Every size and spot the clip shows, in order, as the page draws it.
    const shown: string[] = [];
    const record = () => {
      const now = `${(picture as HTMLElement).style.width} at ${spot.style.left},${spot.style.top}`;
      if (shown.at(-1) !== now) shown.push(now);
    };
    record();
    const observer = new MutationObserver(record);
    observer.observe(picture, { attributes: true });
    observer.observe(spot, { attributes: true });

    await dragCorner(user, "Yardage, page 1", 204, 0);
    await drag(user, "Yardage, page 1", 100, 50);
    await screen.findByText(/stay where and how you leave them/);
    observer.disconnect();

    // Growing, then moving, with no step back to an earlier size or spot.
    expect(shown.indexOf("408px at 0px,0px")).toBe(0);
    expect(shown.lastIndexOf("408px at 0px,0px")).toBe(0);
    expect(shown.filter((step) => step === "612px at 0px,0px")).toHaveLength(1);
    expect(shown.at(-1)).toBe("612px at 100px,50px");
  });

  it("stays where she left it when she drags it again before the first move has saved", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    // A slow connection: each move reaches the server a moment after she lets go.
    server.use(
      http.put("*/api/v1/patterns/:id/whiteboards/:boardId/items/:clipId", async () => {
        await delay(150);
      }),
    );
    const user = userEvent.setup();
    await openBoard(user);
    const spot = await spotOf("Yardage, page 1");
    const shown: string[] = [];
    const record = () => {
      const now = `${spot.style.left},${spot.style.top}`;
      if (shown.at(-1) !== now) shown.push(now);
    };
    record();
    const observer = new MutationObserver(record);
    observer.observe(spot, { attributes: true });

    await drag(user, "Yardage, page 1", 100, 0);
    await drag(user, "Yardage, page 1", 100, 0);
    // Wait for both saves, and the board reloads that follow them, to finish.
    await waitFor(() => {
      expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 200, y: 0 }]);
    });
    await act(async () => {
      await delay(400);
    });
    await drag(user, "Yardage, page 1", 100, 0);
    await waitFor(() => {
      expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 300, y: 0 }]);
    });
    await act(async () => {
      await delay(400);
    });
    observer.disconnect();

    // Each drag's halfway point, then where she let go; never back to an older spot.
    expect(shown).toEqual([
      "0px,0px",
      "50px,0px",
      "100px,0px",
      "150px,0px",
      "200px,0px",
      "250px,0px",
      "300px,0px",
    ]);
  });

  it("puts the old size back and says so when a resize isn't saved", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    server.use(
      http.put("*/api/v1/patterns/:id/whiteboards/:boardId/items/:clipId", () =>
        error(500, "server_error", "The server failed."),
      ),
    );
    const user = userEvent.setup();
    await openBoard(user);
    await user.click(await clipButton("Yardage, page 1"));

    await dragCorner(user, "Yardage, page 1", 204, 0);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That change wasn’t saved. The server failed.",
    );
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "408px", height: "264px" });
  });

  it("keeps a resized clip between 96 and 1,600 pixels on its longer side", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    await user.click(await clipButton("Yardage, page 1"));

    await dragCorner(user, "Yardage, page 1", 5000, 0);
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "1600px", height: "1035px" });

    await dragCorner(user, "Yardage, page 1", -5000, -5000);
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "96px", height: "62px" });
  });

  it("lets her resize a clip with the + and − keys", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const button = await clipButton("Yardage, page 1");
    expect(button).toHaveAccessibleDescription(expect.stringContaining("+ and − to resize it"));
    button.focus();
    await user.keyboard("+");

    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "449px", height: "291px" });
    expect(savedSizes()).toEqual([{ clip_id: clip.id, x: 0, y: 0, width: 449 }]);

    await user.keyboard("-");
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "408px", height: "264px" });
    expect(await clipButton("Yardage, page 1")).toHaveFocus();
  });

  it("keeps a clip's size when she moves it", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    seedBoardItem(PATTERN, clip.id, 40, 40, 600);
    const user = userEvent.setup();
    await openBoard(user);

    await drag(user, "Yardage, page 1", 100, 100);

    expect(savedSizes()).toEqual([{ clip_id: clip.id, x: 140, y: 140, width: 600 }]);
    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "600px" });
  });

  it("puts a resized clip back to its printed size with Reset size", async () => {
    seedOwnPattern();
    const resized = seedClip(PATTERN, { title: "Yardage" });
    const printed = seedClip(PATTERN, { title: "Sizing chart" });
    seedBoardItem(PATTERN, resized.id, 40, 40, 600);
    seedBoardItem(PATTERN, printed.id, 700, 40);
    const user = userEvent.setup();
    await openBoard(user);

    // A clip already at printed size has nothing to reset.
    await user.click(await clipButton("Sizing chart, page 1"));
    expect(screen.queryByRole("button", { name: "Reset size" })).not.toBeInTheDocument();

    await user.click(await clipButton("Yardage, page 1"));
    await user.click(screen.getByRole("button", { name: "Reset size" }));

    expect(await pictureOf("Yardage, page 1")).toHaveStyle({ width: "408px", height: "264px" });
    expect(savedSizes()).toEqual([
      { clip_id: printed.id, x: 700, y: 40, width: null },
      { clip_id: resized.id, x: 40, y: 40, width: null },
    ]);
    expect(await clipButton("Yardage, page 1")).toHaveFocus();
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
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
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
      "That change wasn’t saved. The server failed.",
    );
    expect(await spotOf("Yardage, page 1")).toHaveStyle({ left: "40px", top: "40px" });
  });

  it("shows an error with a retry that works when the board fails to load", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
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
