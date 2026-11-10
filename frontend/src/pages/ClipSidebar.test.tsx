import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, seedClip, seedClipOnBoard, seedPatterns, seedUser } from "../test/handlers";
import { placeOnScreen } from "../test/pointer";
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

const savedList = () => screen.findByRole("list", { name: "Saved clips" });
const addButton = (title: string) => screen.findByRole("button", { name: `Add ${title} to board` });
const savedSpots = () =>
  (fake.boardItems.get(PATTERN) ?? []).map(({ clip_id, x, y, width }) => ({
    clip_id,
    x,
    y,
    width,
  }));

/**
 * Lay the page out on screen: the sidebar picture of `title` at (0, 0), 192 by 124
 * (a default clip shrunk to fit), and the board's visible area at (300, 100), 600 by
 * 400, scrolled to its top-left corner. Returns the picture to drag.
 */
async function layOut(title: string): Promise<HTMLElement> {
  const picture = await screen.findByTitle(`Drag ${title} onto the board`);
  placeOnScreen(picture, { left: 0, top: 0, width: 192, height: 124 });
  const board = screen.getByRole("list", { name: "Whiteboard" });
  const area = board.parentElement;
  if (!area) throw new Error("The board has no scroll area.");
  placeOnScreen(area, { left: 300, top: 100, width: 600, height: 400 });
  placeOnScreen(board, { left: 300, top: 100, width: 760, height: 384 });
  return picture;
}

describe("Clip sidebar", () => {
  it("drops a clip dragged from the sidebar where she lets go, at printed size", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const picture = await layOut("Yardage");

    // She holds the picture a quarter of the way in, and lets go over the board.
    await user.pointer([
      { keys: "[MouseLeft>]", target: picture, coords: { clientX: 48, clientY: 31 } },
      { target: picture, coords: { clientX: 300, clientY: 200 } },
      { target: picture, coords: { clientX: 600, clientY: 300 } },
      { keys: "[/MouseLeft]", target: picture, coords: { clientX: 600, clientY: 300 } },
    ]);

    // The printed clip is 408 by 264, held a quarter of the way in: (600 - 300 - 102, 300 - 100 - 66).
    const spot = (await screen.findByRole("button", { name: "Yardage, page 1" })).closest("li");
    expect(spot).toHaveStyle({ left: "198px", top: "134px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 198, y: 134, width: null }]);
    expect(within(await savedList()).getByText("✓ On board")).toBeVisible();
  });

  it("leaves the clip in the sidebar when she lets go outside the board", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const picture = await layOut("Yardage");

    await user.pointer([
      { keys: "[MouseLeft>]", target: picture, coords: { clientX: 48, clientY: 31 } },
      { target: picture, coords: { clientX: 150, clientY: 200 } },
      { keys: "[/MouseLeft]", target: picture, coords: { clientX: 150, clientY: 200 } },
    ]);

    expect(await addButton("Yardage")).toBeVisible();
    expect(savedSpots()).toEqual([]);
  });

  it("drops the clip where it was last pulled to when the browser misses the release", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const picture = await layOut("Yardage");

    await user.pointer([
      { keys: "[MouseLeft>]", target: picture, coords: { clientX: 48, clientY: 31 } },
      { target: picture, coords: { clientX: 600, clientY: 300 } },
      { keys: "[/MouseLeft]", target: document.body, coords: { clientX: 600, clientY: 300 } },
    ]);
    // The pointer then moves on with no button down.
    await user.pointer([{ target: picture, coords: { clientX: 800, clientY: 450 } }]);

    await waitFor(() => {
      expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 198, y: 134, width: null }]);
    });
  });

  it("does nothing when she only clicks the picture", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);
    const picture = await layOut("Yardage");

    await user.click(picture);

    expect(await addButton("Yardage")).toBeVisible();
    expect(savedSpots()).toEqual([]);
  });

  it("can't put a clip on the board twice", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const card = within(await savedList()).getByRole("listitem");
    expect(card).toHaveTextContent("✓ On board");
    expect(within(card).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTitle("Yardage is on the board")).toBeVisible();
  });

  it("finds clips by title or clip tag", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage", tags: ["fabric"] });
    seedClip(PATTERN, { title: "Sizing chart" });
    const user = userEvent.setup();
    await openBoard(user);

    const search = await screen.findByLabelText("Find a clip");
    await user.type(search, "FABRIC");
    expect(within(await savedList()).getAllByRole("listitem")).toHaveLength(1);
    expect(await addButton("Yardage")).toBeVisible();

    await user.clear(search);
    await user.type(search, "sizing");
    expect(await addButton("Sizing chart")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add Yardage to board" })).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "zipper");
    expect(screen.getByText("No clips match “zipper”.")).toBeVisible();
  });

  it("shows and hides the list with a button on small screens", async () => {
    seedOwnPattern();
    seedClip(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    const toggle = await screen.findByRole("button", { name: "Show clips" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Hide clips" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});

describe("Removing a clip from the board", () => {
  it("sends it back to the sidebar, keeps the clip, and puts focus on Add to board", async () => {
    seedOwnPattern();
    const clip = seedClipOnBoard(PATTERN, { title: "Yardage" });
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await screen.findByRole("button", { name: "Yardage, page 1" }));
    const options = screen.getByRole("group", { name: "Options for Yardage" });
    await user.click(within(options).getByRole("button", { name: "Remove from board" }));

    expect(await addButton("Yardage")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Yardage, page 1" })).not.toBeInTheDocument();
    expect(savedSpots()).toEqual([]);
    expect(fake.clips.find((c) => c.id === clip.id)?.isDeleted).toBe(false);
  });

  it("puts a removed clip back at printed size when she adds it again", async () => {
    seedOwnPattern();
    const clip = seedClip(PATTERN, { title: "Yardage" });
    fake.boardItems.set(PATTERN, [
      { clip_id: clip.id, x: 300, y: 300, width: 600, moved_at: "2026-10-02T00:00:00Z" },
    ]);
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await screen.findByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Remove from board" }));
    await user.click(await addButton("Yardage"));

    const picture = (await screen.findByRole("button", { name: "Yardage, page 1" }))
      .firstElementChild;
    expect(picture).toHaveStyle({ width: "408px", height: "264px" });
    expect(savedSpots()).toEqual([{ clip_id: clip.id, x: 0, y: 0, width: null }]);
  });

  it("puts the clip back on the board and says so when the removal isn't saved", async () => {
    seedOwnPattern();
    seedClipOnBoard(PATTERN, { title: "Yardage" });
    server.use(
      http.delete("*/api/v1/patterns/:id/whiteboards/:boardId/items/:clipId", () =>
        error(500, "server_error", "The server failed."),
      ),
    );
    const user = userEvent.setup();
    await openBoard(user);

    await user.click(await screen.findByRole("button", { name: "Yardage, page 1" }));
    await user.click(screen.getByRole("button", { name: "Remove from board" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That change wasn’t saved. The server failed.",
    );
    expect(await screen.findByRole("button", { name: "Yardage, page 1" })).toBeVisible();
    expect(savedSpots()).toHaveLength(1);
  });
});
