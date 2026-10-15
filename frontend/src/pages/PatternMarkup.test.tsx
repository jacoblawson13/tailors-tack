import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  it("is off at first; Draw turns on the tools and the side scroll bar, and off again", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    openPattern(user);

    const draw = await screen.findByRole("button", { name: "Draw" });
    expect(draw).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("scrollbar")).not.toBeInTheDocument();

    await user.click(draw);

    expect(draw).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Pen" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Colour")).toHaveValue("#d81b60");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("scrollbar", { name: "Scroll the pattern" })).toBeVisible();
    expect(screen.getByRole("application", { name: "Draw on page 1" })).toHaveAccessibleDescription(
      /Draw on a page with a finger, an Apple Pencil, or the mouse\. Scroll with the bar on the right\./,
    );

    await user.click(draw);

    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.queryByRole("scrollbar")).not.toBeInTheDocument();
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

describe("The side scroll bar", () => {
  it("scrolls a screen at a time with Page Up and Page Down, and to the ends with Home and End", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);

    screen.getByRole("scrollbar", { name: "Scroll the pattern" }).focus();
    await user.keyboard("{PageDown}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{Home}");

    expect(scrollBy.mock.calls).toEqual([[{ top: window.innerHeight }], [{ top: -40 }]]);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    scrollBy.mockRestore();
    scrollTo.mockRestore();
  });

  /** Give the page and the bar a size: the pattern is four screens tall. */
  function layOut(bar: HTMLElement) {
    Object.defineProperty(bar, "clientHeight", { configurable: true, value: 768 });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: window.innerHeight * 4,
    });
    fireEvent(window, new Event("resize"));
  }

  afterEach(() => {
    // Undo layOut's override so other tests see jsdom's own value again.
    Reflect.deleteProperty(document.documentElement, "scrollHeight");
  });

  it("moves the thumb with her finger, scrolling the same share of the pattern and naming the page", async () => {
    seedOwnPattern();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const bar = screen.getByRole("scrollbar", { name: "Scroll the pattern" });
    layOut(bar);
    const thumb = bar.firstElementChild;
    if (!(thumb instanceof HTMLElement)) throw new Error("Expected the scroll bar's thumb.");

    // The thumb is a quarter of the bar (one screen of four), so it travels 576 of 768
    // pixels. Dragging it a quarter of that travel scrolls a quarter of the pattern.
    await user.pointer([
      { keys: "[TouchA>]", target: thumb, coords: { clientY: 100 } },
      { pointerName: "TouchA", target: thumb, coords: { clientY: 244 } },
    ]);

    expect(scrollTo).toHaveBeenLastCalledWith({ top: (window.innerHeight * 3) / 4 });
    expect(thumb).toHaveStyle({ top: "144px" });
    expect(within(bar).getByText(/^Page \d+ of \d+$/)).toBeVisible();

    await user.pointer({ keys: "[/TouchA]", target: thumb, coords: { clientY: 244 } });

    expect(within(bar).queryByText(/^Page \d+ of \d+$/)).not.toBeInTheDocument();
    scrollTo.mockRestore();
  });

  it("keeps to the bar's measure from the start of a drag when the window changes height", async () => {
    seedOwnPattern();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const bar = screen.getByRole("scrollbar", { name: "Scroll the pattern" });
    layOut(bar);
    const thumb = bar.firstElementChild;
    if (!(thumb instanceof HTMLElement)) throw new Error("Expected the scroll bar's thumb.");

    await user.pointer({ keys: "[TouchA>]", target: thumb, coords: { clientY: 100 } });
    // Mid-drag the pattern doubles in height, as when Safari's toolbar or a page's
    // size changes. The thumb must not leap: the drag keeps its starting measure.
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: window.innerHeight * 8,
    });
    fireEvent(window, new Event("resize"));
    await user.pointer({ pointerName: "TouchA", target: thumb, coords: { clientY: 244 } });

    expect(scrollTo).toHaveBeenLastCalledWith({ top: (window.innerHeight * 3) / 4 });
    expect(thumb).toHaveStyle({ top: "144px" });
    scrollTo.mockRestore();
  });

  it("does not move the pattern when she taps the bar outside the thumb", async () => {
    seedOwnPattern();
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const bar = screen.getByRole("scrollbar", { name: "Scroll the pattern" });
    layOut(bar);
    placeOnScreen(bar, { left: 980, top: 0, width: 44, height: 768 });

    await user.pointer({ keys: "[TouchA]", target: bar, coords: { clientY: 700 } });

    expect(scrollBy).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    scrollBy.mockRestore();
    scrollTo.mockRestore();
  });

  it("stops the browser's own scrolling from starting on the bar", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const bar = screen.getByRole("scrollbar", { name: "Scroll the pattern" });
    const thumb = bar.firstElementChild;
    if (!thumb) throw new Error("Expected the scroll bar's thumb.");

    // fireEvent returns false when a listener cancelled the event's default action:
    // here, Safari scrolling the page under the finger.
    expect(fireEvent.touchStart(thumb, { cancelable: true, touches: [{ clientY: 100 }] })).toBe(
      false,
    );
    expect(fireEvent.touchMove(thumb, { cancelable: true, touches: [{ clientY: 140 }] })).toBe(
      false,
    );
  });

  it("is reached with Tab like any other control", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    const bar = screen.getByRole("scrollbar", { name: "Scroll the pattern" });

    expect(bar).toHaveAttribute("tabindex", "0");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveAttribute("aria-valuetext", expect.stringMatching(/^Page 1 of \d+$/));
  });
});
