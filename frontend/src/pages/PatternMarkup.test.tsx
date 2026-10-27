import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http } from "msw";

import { error, fake, liveStrokes, seedPatterns, seedStroke, seedUser } from "../test/handlers";
import { placeOnScreen } from "../test/pointer";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// In a fresh fake the user is id 1, so her pattern is id 2.
const PATTERN = 2;
const STROKES_URL = "*/api/v1/patterns/:id/strokes";

function seedOwnPattern(): void {
  const owner = seedUser();
  seedPatterns(1, owner.id);
}

/** What she sees drawn on a page: "Drawings on page 1: 2 lines", or nothing at all. */
const drawingsOn = (pageNumber: number) =>
  screen.queryByRole("img", { name: new RegExp(`^Drawings on page ${String(pageNumber)}:`) });

function openPattern(user: UserEvent) {
  renderRoute(`/patterns/${String(PATTERN)}`);
  return user;
}

async function turnOnDrawing(user: UserEvent) {
  openPattern(user);
  await user.click(await screen.findByRole("button", { name: "Draw" }));
}

/** The drawing surface over a page, placed at (0, 0) on screen, 500 x 1000 pixels. */
function surface(pageNumber = 1, action: "Draw" | "Erase" = "Draw") {
  const element = screen.getByRole("application", {
    name: `${action} on page ${String(pageNumber)}`,
  });
  placeOnScreen(element, { left: 0, top: 0, width: 500, height: 1000 });
  return element;
}

/** Press at the first point, move through the rest, and let go at the last. */
async function stroke(user: UserEvent, target: Element, points: [number, number][]) {
  const [first, ...rest] = points;
  if (!first) return;
  const last = rest.at(-1) ?? first;
  await user.pointer([
    { keys: "[MouseLeft>]", target, coords: { clientX: first[0], clientY: first[1] } },
    ...rest.map(([x, y]) => ({ target, coords: { clientX: x, clientY: y } })),
    { keys: "[/MouseLeft]", target, coords: { clientX: last[0], clientY: last[1] } },
  ]);
}

describe("Seeing her drawings", () => {
  it("shows each page's saved lines over that page, and none on the others", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, { page_number: 1 });
    seedStroke(PATTERN, { page_number: 1 });
    seedStroke(PATTERN, { page_number: 3 });
    renderRoute(`/patterns/${String(PATTERN)}`);

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 2 lines" })).toBeVisible();
    expect(screen.getByRole("img", { name: "Drawings on page 3: 1 line" })).toBeVisible();
    expect(drawingsOn(2)).not.toBeInTheDocument();
    // Draw mode is off: her lines are shown, but nothing on the page takes the pen.
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
  });

  it("explains when a page's drawings couldn't be loaded, and Try again loads them", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, { page_number: 2 });
    server.use(
      http.get(
        STROKES_URL,
        () => error(500, "internal_error", "Something went wrong on our side."),
        { once: true },
      ),
    );
    const user = openPattern(userEvent.setup());

    // Only the first page's request fails; the others load normally.
    const alert = await screen.findByText(/drawings on page 1 couldn’t be loaded/i);
    expect(screen.getByRole("img", { name: "Drawings on page 2: 1 line" })).toBeVisible();

    seedStroke(PATTERN, { page_number: 1 });
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 1 line" })).toBeVisible();
    expect(alert).not.toBeInTheDocument();
  });
});

describe("Draw mode", () => {
  it("is off at first; Draw turns on the tools and the page arrows, and off again", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    openPattern(user);

    const draw = await screen.findByRole("button", { name: "Draw" });
    expect(draw).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Next page" })).not.toBeInTheDocument();

    await user.click(draw);

    expect(draw).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Pen" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Colour")).toHaveValue("#d81b60");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Next page" })).toBeVisible();
    expect(screen.getByRole("application", { name: "Draw on page 1" })).toHaveAccessibleDescription(
      /Draw on a page with a finger, an Apple Pencil, or the mouse\. Move through the pattern with the arrows beside the page number\./,
    );

    await user.click(draw);

    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next page" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pen" })).not.toBeInTheDocument();
  });

  it("is one tool at a time with the clip tool", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    openPattern(user);
    const draw = await screen.findByRole("button", { name: "Draw" });
    const clip = screen.getByRole("button", { name: "Clip an area" });

    await user.click(clip);
    await user.click(draw);

    expect(clip).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("application", { name: /Select an area/ })).not.toBeInTheDocument();

    await user.click(clip);

    expect(draw).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("application", { name: /Draw on page/ })).not.toBeInTheDocument();
  });
});

describe("Drawing with the pen", () => {
  it("saves a line where she drew it, in the pen's colour, and shows it on the page", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    await stroke(user, surface(1), [
      [100, 200],
      [150, 250],
      [250, 300],
    ]);

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 1 line" })).toBeVisible();
    expect(liveStrokes(PATTERN)).toEqual([
      expect.objectContaining({
        page_number: 1,
        // Fractions of the 500 x 1000 page: (100, 200) is 0.2 across, 0.2 down.
        points: [
          [0.2, 0.2],
          [0.3, 0.25],
          [0.5, 0.3],
        ],
        color: "#d81b60",
        width: 0.004,
      }),
    ]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  it("saves a tap as a dot", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    await stroke(user, surface(2), [[250, 500]]);

    expect(await screen.findByRole("img", { name: "Drawings on page 2: 1 line" })).toBeVisible();
    expect(liveStrokes(PATTERN).map((s) => [s.page_number, s.points])).toEqual([[2, [[0.5, 0.5]]]]);
  });

  it("uses the colour she picks for her next line", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    fireEvent.input(screen.getByLabelText("Colour"), { target: { value: "#1e88e5" } });
    await stroke(user, surface(1), [
      [10, 10],
      [60, 60],
    ]);

    await waitFor(() => {
      expect(liveStrokes(PATTERN).map((s) => s.color)).toEqual(["#1e88e5"]);
    });
  });

  it("ignores a second finger or a resting palm while a line is being drawn", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);

    fireEvent.pointerDown(page, { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.pointerDown(page, { pointerId: 2, pointerType: "touch", clientX: 400, clientY: 900 });
    fireEvent.pointerMove(page, { pointerId: 2, pointerType: "touch", clientX: 450, clientY: 950 });
    fireEvent.pointerMove(page, { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerUp(page, { pointerId: 2, pointerType: "touch", clientX: 450, clientY: 950 });
    fireEvent.pointerUp(page, { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 });

    await waitFor(() => {
      expect(liveStrokes(PATTERN).map((s) => s.points)).toEqual([
        [
          [0.1, 0.05],
          [0.2, 0.1],
        ],
      ]);
    });
  });

  it("includes an Apple Pencil's final pointer-up position in the saved line", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);

    fireEvent.pointerDown(page, { pointerId: 7, pointerType: "pen", clientX: 50, clientY: 50 });
    fireEvent.pointerMove(page, { pointerId: 7, pointerType: "pen", clientX: 100, clientY: 100 });
    fireEvent.pointerUp(page, { pointerId: 7, pointerType: "pen", clientX: 200, clientY: 300 });

    await waitFor(() => {
      expect(liveStrokes(PATTERN)[0]?.points).toEqual([
        [0.1, 0.05],
        [0.2, 0.1],
        [0.4, 0.3],
      ]);
    });
  });

  it("drops a line when the browser takes the pointer away mid-line", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);

    fireEvent.pointerDown(page, { pointerId: 1, pointerType: "pen", clientX: 50, clientY: 50 });
    fireEvent.pointerMove(page, { pointerId: 1, pointerType: "pen", clientX: 100, clientY: 100 });
    expect(screen.getByRole("img", { name: "Drawings on page 1: 0 lines" })).toBeVisible();
    fireEvent.pointerCancel(page, { pointerId: 1, pointerType: "pen" });

    expect(drawingsOn(1)).not.toBeInTheDocument();
    expect(fake.strokes).toEqual([]);
  });

  it("removes the line and says so when it couldn't be saved", async () => {
    seedOwnPattern();
    server.use(
      http.post(STROKES_URL, () =>
        error(500, "internal_error", "Something went wrong on our side."),
      ),
    );
    const user = userEvent.setup();
    await turnOnDrawing(user);

    await stroke(user, surface(1), [
      [10, 10],
      [60, 60],
    ]);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That line wasn’t saved. Something went wrong on our side.",
    );
    expect(drawingsOn(1)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
});

describe("Erasing", () => {
  it("erases a line she rubs over, and leaves the lines she misses", async () => {
    seedOwnPattern();
    // A line across the top of page 1, and one across the bottom.
    const top = seedStroke(PATTERN, {
      points: [
        [0.1, 0.1],
        [0.9, 0.1],
      ],
    });
    const bottom = seedStroke(PATTERN, {
      points: [
        [0.1, 0.9],
        [0.9, 0.9],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    expect(await screen.findByRole("img", { name: "Drawings on page 1: 2 lines" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Eraser" }));
    // Rub across the top line, 100 pixels down on a 1000-pixel page.
    await stroke(user, surface(1, "Erase"), [
      [200, 140],
      [250, 105],
      [300, 140],
    ]);

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 1 line" })).toBeVisible();
    expect(liveStrokes(PATTERN).map((s) => s.id)).toEqual([bottom.id]);
    expect(fake.strokes.find((s) => s.id === top.id)?.isDeleted).toBe(true);
  });

  it("catches a line a fast sweep crosses between two pointer reports", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));

    // From 100 pixels above the line to 100 below it, with no report in between.
    await stroke(user, surface(1, "Erase"), [
      [250, 400],
      [250, 600],
    ]);

    await waitFor(() => {
      expect(drawingsOn(1)).not.toBeInTheDocument();
    });
    expect(liveStrokes(PATTERN)).toEqual([]);
  });

  it("puts the line back and says so when it couldn't be erased", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    server.use(
      http.delete(`${STROKES_URL}/:strokeId`, () =>
        error(500, "internal_error", "Something went wrong on our side."),
      ),
    );
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });

    await user.click(screen.getByRole("button", { name: "Eraser" }));
    await stroke(user, surface(1, "Erase"), [[250, 500]]);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That line wasn’t erased. Something went wrong on our side.",
    );
    expect(screen.getByRole("img", { name: "Drawings on page 1: 1 line" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("switches back to the pen when she picks a colour", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    await user.click(screen.getByRole("button", { name: "Eraser" }));
    fireEvent.input(screen.getByLabelText("Colour"), { target: { value: "#000000" } });

    expect(screen.getByRole("button", { name: "Pen" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("application", { name: "Draw on page 1" })).toBeVisible();
  });
});

describe("Undo", () => {
  it("takes back the last line drawn", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await stroke(user, surface(1), [
      [10, 10],
      [60, 60],
    ]);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });

    await user.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => {
      expect(drawingsOn(1)).not.toBeInTheDocument();
    });
    expect(liveStrokes(PATTERN)).toEqual([]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("brings back every line one sweep of the eraser removed", async () => {
    seedOwnPattern();
    // Two lines crossing the middle of page 1.
    seedStroke(PATTERN, {
      points: [
        [0.5, 0.1],
        [0.5, 0.9],
      ],
    });
    seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 2 lines" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    await stroke(user, surface(1, "Erase"), [[250, 500]]);
    await waitFor(() => {
      expect(drawingsOn(1)).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });

    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 2 lines" })).toBeVisible();
    expect(liveStrokes(PATTERN)).toHaveLength(2);
  });

  it("says so when undo is refused, and keeps the step to try again", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, { points: [[0.5, 0.5]] });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    await stroke(user, surface(1, "Erase"), [[250, 500]]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });
    // Brought back somewhere else meanwhile (another tab): the server refuses with 409.
    for (const s of fake.strokes) s.isDeleted = false;

    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Undo didn’t work\. Stroke \d+ has not been erased\.$/,
    );
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
  });
});

describe("Moving through the pattern in draw mode", () => {
  /** Lay page 1 out at `top`, `height` pixels tall, with page 2 just below it. */
  function layOutPages(top: number, height: number) {
    placeOnScreen(screen.getByRole("figure", { name: "Page 1 of 3" }), {
      left: 0,
      top,
      width: 500,
      height,
    });
    placeOnScreen(screen.getByRole("figure", { name: "Page 2 of 3" }), {
      left: 0,
      top: top + height + 16,
      width: 500,
      height,
    });
  }

  it("brings the next page's top up to the toolbar when this page fits on screen", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    layOutPages(8, 700);

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // Page 2 starts at 8 + 700 + 16 = 724; it stops 8 pixels below the toolbar.
    expect(scrollBy).toHaveBeenCalledWith({ top: 716 });
    scrollBy.mockRestore();
  });

  it("shows the rest of a page taller than the screen before moving on, a screenful at most", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    layOutPages(8, 2000);

    await user.click(screen.getByRole("button", { name: "Next page" }));

    // A screenful less a little overlap, so she keeps her place.
    expect(scrollBy).toHaveBeenCalledWith({ top: window.innerHeight - 48 });
    scrollBy.mockRestore();
  });

  it("goes back to the top of this page before the page before it", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    layOutPages(-300, 2000);

    await user.click(screen.getByRole("button", { name: "Previous page" }));

    expect(scrollBy).toHaveBeenCalledWith({ top: -300 });
    scrollBy.mockRestore();
  });

  it("stays put on Previous at the top of the first page", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    layOutPages(8, 700);

    await user.click(screen.getByRole("button", { name: "Previous page" }));

    expect(scrollBy).not.toHaveBeenCalled();
    scrollBy.mockRestore();
  });
});
