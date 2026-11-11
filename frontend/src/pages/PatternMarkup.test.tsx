import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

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

    await user.click(screen.getByRole("button", { name: "Colours" }));
    fireEvent.input(screen.getByLabelText("Colour"), { target: { value: "#1e88e5" } });
    await stroke(user, surface(1), [
      [10, 10],
      [60, 60],
    ]);

    await waitFor(() => {
      expect(liveStrokes(PATTERN).map((s) => s.color)).toEqual(["#1e88e5"]);
    });
  });

  it("opens the colour panel without changing the drawing toolbar height", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(`/patterns/${String(PATTERN)}`);
    await user.click(await screen.findByRole("button", { name: "Draw" }));
    await user.click(screen.getByRole("button", { name: "Colours" }));
    const palette = screen.getByRole("group", { name: "Quick pen colours" }).parentElement;
    expect(palette).toHaveClass("absolute", "top-full");
    expect(screen.getByRole("button", { name: "Colours" }).closest(".sticky")).toHaveClass(
      "z-[50]",
    );
    expect(screen.getByRole("slider", { name: "Pen thickness" })).toBeInTheDocument();
  });

  it("keeps the quick palette collapsed until requested, with labelled accessible swatches", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    const toggle = screen.getByRole("button", { name: "Colours" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Use Blue pen" })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Use Rose pen" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(toggle);
    expect(screen.queryByRole("button", { name: "Use Blue pen" })).not.toBeInTheDocument();
  });

  it("accepts arbitrary hex colours without closing or moving the size control", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const size = screen.getByRole("group", { name: "Drawing size" });
    await user.click(screen.getByRole("button", { name: "Colours" }));
    const hex = screen.getByRole("textbox", { name: "Hex pen colour" });
    await user.clear(hex);
    await user.type(hex, "#12aBc4");
    expect(screen.getByLabelText("Colour")).toHaveValue("#12abc4");
    const palette = screen.getByRole("group", { name: "Quick pen colours" }).parentElement;
    expect(palette).toHaveClass("absolute", "top-full");
    expect(size.closest(".sticky")).toContainElement(palette);
    await user.clear(hex);
    await user.type(hex, "#12");
    await user.tab();
    expect(hex).toHaveValue("#12abc4");
  });

  it("samples the PDF canvas with the eyedropper without creating a stroke", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const canvas = screen.getByRole("figure", { name: "Page 1 of 3" }).querySelector("canvas");
    if (!canvas) throw new Error("Expected the PDF page canvas");
    canvas.width = 600;
    canvas.height = 1200;
    placeOnScreen(canvas, { left: 0, top: 0, width: 500, height: 1000 });
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([18, 52, 86, 255]) }) }),
    });
    await user.click(screen.getByRole("button", { name: "Colours" }));
    await user.click(screen.getByRole("button", { name: "Pick from page" }));
    const page = surface(1);
    fireEvent.pointerDown(page, {
      pointerId: 51,
      pointerType: "mouse",
      button: 0,
      clientX: 200,
      clientY: 400,
    });
    fireEvent.pointerUp(page, {
      pointerId: 51,
      pointerType: "mouse",
      button: 0,
      clientX: 200,
      clientY: 400,
    });
    expect(screen.getByLabelText("Colour")).toHaveValue("#123456");
    expect(liveStrokes(PATTERN)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Colours" }));
    expect(screen.getByRole("button", { name: "Pick from page" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("samples after a stationary hold, canceling the unsaved dot", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const canvas = screen.getByRole("figure", { name: "Page 1 of 3" }).querySelector("canvas");
    if (!canvas) throw new Error("Expected the PDF page canvas");
    canvas.width = 500;
    canvas.height = 1000;
    placeOnScreen(canvas, { left: 0, top: 0, width: 500, height: 1000 });
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: () => ({
        getImageData: () => ({ data: new Uint8ClampedArray([170, 187, 204, 255]) }),
      }),
    });
    const page = surface(1);
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(page, {
        pointerId: 78,
        pointerType: "mouse",
        button: 0,
        clientX: 100,
        clientY: 200,
      });
      expect(drawingsOn(1)).toBeVisible();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(drawingsOn(1)).not.toBeInTheDocument();
      fireEvent.pointerUp(page, {
        pointerId: 78,
        pointerType: "mouse",
        button: 0,
        clientX: 100,
        clientY: 200,
      });
      expect(screen.getByLabelText("Colour")).toHaveValue("#aabbcc");
      expect(liveStrokes(PATTERN)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps brush size steady while the colours panel floats outside the drawing rail", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    const size = screen.getByRole("group", { name: "Drawing size" });
    const toggle = screen.getByRole("button", { name: "Colours" });
    const id = toggle.getAttribute("aria-controls");
    expect(id).toBeTruthy();
    const palette = document.getElementById(id ?? "");
    expect(palette).not.toBeNull();

    const drawingRail = screen.getByRole("toolbar", { name: "Drawing tools" });
    expect(drawingRail).toContainElement(size);
    expect(drawingRail).not.toContainElement(palette);
    expect(palette).toHaveClass("absolute", "top-full");
    expect(size.closest(".sticky")).toContainElement(palette);
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(palette).toBeVisible();
    expect(screen.getByRole("slider", { name: "Pen thickness" })).toBeVisible();
    expect(drawingRail).toContainElement(size);
    expect(drawingRail).not.toContainElement(palette);

    await user.click(screen.getByRole("button", { name: "Eraser" }));
    expect(screen.getByRole("slider", { name: "Eraser size" })).toBeVisible();
    expect(drawingRail).toContainElement(size);
    expect(drawingRail).not.toContainElement(palette);
  });

  it("selects a quick colour for the next stroke and returns focus to the palette toggle", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);

    await user.click(screen.getByRole("button", { name: "Colours" }));
    await user.click(screen.getByRole("button", { name: "Use Green pen" }));
    expect(screen.getByRole("button", { name: "Colours" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Colours" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await stroke(user, surface(1), [
      [20, 40],
      [50, 60],
    ]);

    await waitFor(() => {
      expect(liveStrokes(PATTERN)[0]).toEqual(
        expect.objectContaining({ color: "#43a047", width: 0.004 }),
      );
    });
  });

  it("saves arbitrary pen widths from the size slider without changing old strokes", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const slider = screen.getByRole("slider", { name: "Pen thickness" });
    fireEvent.change(slider, { target: { value: "0.002" } });
    await stroke(user, surface(1), [
      [10, 20],
      [30, 40],
    ]);
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    });
    fireEvent.change(slider, { target: { value: "0.008" } });
    await stroke(user, surface(1), [
      [40, 60],
      [70, 90],
    ]);
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(2);
    });
    expect(liveStrokes(PATTERN).map((s) => s.width)).toEqual([0.002, 0.008]);
    expect(slider).toHaveValue("0.008");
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

  it("pinches to zoom with Draw still active, discarding the unfinished finger stroke", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    placeOnScreen(figure, { left: 0, top: 0, width: 500, height: 1000 });
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const one = { identifier: 1, clientX: 100, clientY: 200 };
    const two = { identifier: 2, clientX: 200, clientY: 200 };

    try {
      fireEvent.pointerDown(page, {
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 200,
      });
      expect(drawingsOn(1)).toBeVisible(); // Preview, not yet saved.
      act(() => {
        fireEvent.touchStart(page, { touches: [one] });
        fireEvent.touchStart(page, { touches: [one, two] });
      });
      expect(drawingsOn(1)).not.toBeInTheDocument(); // A pinch discards the preview.
      act(() => {
        fireEvent.touchMove(page, {
          touches: [one, { ...two, clientX: 300 }],
        });
      });
      // The old canvas and page layout stay unchanged throughout the gesture.
      // Zoom is committed and the PDF is rerendered only after fingers lift.
      const stack = figure.parentElement as HTMLElement;
      await waitFor(() => {
        expect(stack.style.transform).toMatch(/^translate3d\(.+\) scale\(2\)$/);
      });
      expect(figure).toHaveStyle({ width: "100%" });
      expect(window.localStorage.getItem("pattern-clipper:pattern:2:zoom")).toBe("2");
      expect(screen.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");

      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
        fireEvent.pointerUp(page, {
          pointerId: 1,
          pointerType: "touch",
          clientX: 100,
          clientY: 200,
        });
      });
      expect(liveStrokes(PATTERN)).toEqual([]);
      await user.click(screen.getByRole("button", { name: "More" }));
      expect(screen.getByText("200%")).toBeVisible();
      expect(stack.style.transform).toBe("");
      expect(window.localStorage.getItem("pattern-clipper:pattern:2:zoom")).toBe("5");

      // As soon as both fingers have lifted, an ordinary new stroke works again.
      fireEvent.pointerDown(page, { pointerId: 3, pointerType: "touch", clientX: 50, clientY: 50 });
      fireEvent.pointerUp(page, { pointerId: 3, pointerType: "touch", clientX: 100, clientY: 100 });
      await waitFor(() => {
        expect(liveStrokes(PATTERN)).toHaveLength(1);
      });
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("pans the PDF with two fingers without changing the selected drawing tool", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    placeOnScreen(figure, { left: 0, top: 0, width: 500, height: 1000 });
    const scrolling = screen.getByRole("region", { name: "File pages" });
    scrolling.scrollLeft = 100;
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    try {
      act(() => {
        fireEvent.touchStart(page, {
          touches: [
            { identifier: 1, clientX: 100, clientY: 200 },
            { identifier: 2, clientX: 200, clientY: 200 },
          ],
        });
        fireEvent.touchMove(page, {
          touches: [
            { identifier: 1, clientX: 120, clientY: 225 },
            { identifier: 2, clientX: 220, clientY: 225 },
          ],
        });
      });
      // Moving the fingers updates a compositor transform, not scroll position.
      await waitFor(() => {
        expect((figure.parentElement as HTMLElement).style.transform).toContain("scale(1)");
      });
      expect(scrolling.scrollLeft).toBe(100);
      expect(scrollSpy).not.toHaveBeenCalled();
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      expect(scrolling.scrollLeft).toBe(80);
      expect(scrollSpy).toHaveBeenCalledWith({ top: -25 });
      expect(screen.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
      expect(liveStrokes(PATTERN)).toEqual([]);
    } finally {
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      scrollSpy.mockRestore();
    }
  });

  it("allows panning and zooming together without resizing the PDF layout until release", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    placeOnScreen(figure, { left: 0, top: 0, width: 500, height: 1000 });
    const viewport = screen.getByRole("region", { name: "File pages" });
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const a = { identifier: 5, clientX: 100, clientY: 200 };
    const b = { identifier: 9, clientX: 200, clientY: 200 };
    try {
      act(() => {
        fireEvent.touchStart(page, { touches: [a, b] });
        fireEvent.touchMove(page, {
          touches: [
            { ...b, clientX: 300, clientY: 240 },
            { ...a, clientY: 240 },
          ],
        });
      });
      await waitFor(() => {
        expect((figure.parentElement as HTMLElement).style.transform).toMatch(
          /^translate3d\(.+\) scale\(2\)$/,
        );
      });
      expect(figure).toHaveStyle({ width: "100%" });
      expect(window.localStorage.getItem("pattern-clipper:pattern:2:zoom")).toBe("2");
      // The browser is not asked to scroll or resize the PDF while pinching.
      expect(scrollSpy).not.toHaveBeenCalled();
      expect(viewport).toBeInTheDocument();
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      expect(scrollSpy).toHaveBeenCalled();
      expect(figure).toHaveStyle({ width: "200%" });
      expect((figure.parentElement as HTMLElement).style.transform).toBe("");
      expect(liveStrokes(PATTERN)).toEqual([]);
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("uses a stable origin across successive pinch frames instead of feeding transformed bounds back in", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    placeOnScreen(figure, { left: 0, top: 0, width: 500, height: 1000 });
    const stack = figure.parentElement as HTMLElement;
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    try {
      act(() => {
        fireEvent.touchStart(page, {
          touches: [
            { identifier: 1, clientX: 100, clientY: 200 },
            { identifier: 2, clientX: 200, clientY: 200 },
          ],
        });
        fireEvent.touchMove(page, {
          touches: [
            { identifier: 1, clientX: 100, clientY: 230 },
            { identifier: 2, clientX: 300, clientY: 230 },
          ],
        });
      });
      await waitFor(() => {
        expect(stack.style.transform).toContain("scale(2)");
      });
      const first = stack.style.transform;
      act(() => {
        fireEvent.touchMove(page, {
          touches: [
            { identifier: 1, clientX: 110, clientY: 230 },
            { identifier: 2, clientX: 310, clientY: 230 },
          ],
        });
      });
      await waitFor(() => {
        expect(stack.style.transform).not.toBe(first);
      });
      expect(stack.style.transform).toContain("scale(2)");
      expect(scrollSpy).not.toHaveBeenCalled();
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      expect(stack.style.transform).toBe("");
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("treats slight finger-spacing drift as scrolling rather than unintended zoom", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    placeOnScreen(figure, { left: 0, top: 0, width: 500, height: 1000 });
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    try {
      act(() => {
        fireEvent.touchStart(page, {
          touches: [
            { identifier: 1, clientX: 100, clientY: 200 },
            { identifier: 2, clientX: 200, clientY: 200 },
          ],
        });
        fireEvent.touchMove(page, {
          touches: [
            { identifier: 1, clientX: 120, clientY: 280 },
            { identifier: 2, clientX: 222, clientY: 280 },
          ],
        });
      });
      await waitFor(() => {
        expect((figure.parentElement as HTMLElement).style.transform).toContain("scale(1)");
      });
      expect(scrollSpy).not.toHaveBeenCalled();
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      expect(scrollSpy).toHaveBeenCalledWith({ top: -80 });
      expect(figure).toHaveStyle({ width: "100%" });
      expect(window.localStorage.getItem("pattern-clipper:pattern:2:zoom")).toBe("2");
      expect(liveStrokes(PATTERN)).toEqual([]);
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("keeps the full horizontal scroll range available while pinching an already enlarged page", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    const figure = screen.getByRole("figure", { name: "Page 1 of 3" });
    const stack = figure.parentElement as HTMLElement;
    const frame = stack.parentElement as HTMLElement;
    Object.defineProperty(stack, "scrollWidth", { configurable: true, value: 1200 });
    placeOnScreen(stack, { left: 0, top: 0, width: 600, height: 1200 });
    placeOnScreen(figure, { left: 0, top: 0, width: 600, height: 1200 });
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    try {
      act(() => {
        fireEvent.touchStart(page, {
          touches: [
            { identifier: 1, clientX: 100, clientY: 200 },
            { identifier: 2, clientX: 200, clientY: 200 },
          ],
        });
        fireEvent.touchMove(page, {
          touches: [
            { identifier: 1, clientX: 50, clientY: 200 },
            { identifier: 2, clientX: 250, clientY: 200 },
          ],
        });
      });
      await waitFor(() => {
        expect(stack.style.transform).toMatch(/^translate3d\(.+\) scale\(2\)$/);
      });
      // No spacer resize while the fingers move; the final PDF gets the full
      // enlarged scroll area after the gesture commits.
      expect(frame.style.width).toBe("");
      expect(figure).toHaveStyle({ width: "100%" });
      act(() => {
        fireEvent.touchEnd(page, { touches: [] });
      });
      expect(frame.style.width).toBe("");
      expect(figure).toHaveStyle({ width: "200%" });
    } finally {
      scrollSpy.mockRestore();
    }
  });

  it("does not resume one-finger drawing until the last finger has lifted", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    const page = surface(1);
    act(() => {
      fireEvent.touchStart(page, {
        touches: [
          { identifier: 1, clientX: 100, clientY: 200 },
          { identifier: 2, clientX: 200, clientY: 200 },
        ],
      });
      fireEvent.touchEnd(page, {
        touches: [{ identifier: 1, clientX: 100, clientY: 200 }],
      });
    });
    fireEvent.pointerDown(page, { pointerId: 3, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.pointerUp(page, { pointerId: 3, pointerType: "touch", clientX: 100, clientY: 100 });
    expect(drawingsOn(1)).not.toBeInTheDocument();
    act(() => {
      fireEvent.touchEnd(page, { touches: [] });
    });
    fireEvent.pointerDown(page, { pointerId: 4, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.pointerUp(page, { pointerId: 4, pointerType: "touch", clientX: 100, clientY: 100 });
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    });
  });

  it("does not erase a saved stroke when a second finger turns touch erasing into a pinch", async () => {
    seedOwnPattern();
    const kept = seedStroke(PATTERN, {
      points: [
        [0.1, 0.1],
        [0.9, 0.1],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    const page = surface(1, "Erase");
    fireEvent.pointerDown(page, { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 100 });
    act(() => {
      fireEvent.touchStart(page, {
        touches: [
          { identifier: 1, clientX: 200, clientY: 100 },
          { identifier: 2, clientX: 300, clientY: 100 },
        ],
      });
      fireEvent.touchEnd(page, { touches: [] });
    });
    fireEvent.pointerUp(page, { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 100 });
    expect(liveStrokes(PATTERN).map((stroke) => stroke.id)).toEqual([kept.id]);
    expect(fake.strokes.find((stroke) => stroke.id === kept.id)?.isDeleted).toBe(false);
    expect(screen.getByRole("button", { name: "Eraser" })).toHaveAttribute("aria-pressed", "true");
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
  it("shows surviving fragments as the eraser moves, before committing on release", async () => {
    seedOwnPattern();
    const original = seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    const page = surface(1, "Erase");
    fireEvent.pointerDown(page, {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: 250,
      clientY: 500,
    });

    // Preview only: the saved stroke still exists until the mouse is released.
    const drawing = screen.getByRole("img", { name: "Drawings on page 1: 2 lines" });
    expect(drawing.querySelectorAll("polyline")).toHaveLength(2);
    const rightEndBefore = drawing.querySelectorAll("polyline")[1]?.getAttribute("points");
    expect(fake.strokes.find((s) => s.id === original.id)?.isDeleted).toBe(false);
    expect(screen.getByTestId("eraser-brush-outline")).toBeInTheDocument();

    fireEvent.pointerMove(page, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: 320,
      clientY: 500,
    });
    expect(
      screen.getByRole("img", { name: "Drawings on page 1: 2 lines" }).querySelectorAll("polyline"),
    ).toHaveLength(2);
    const rightEndAfter = screen
      .getByRole("img", { name: "Drawings on page 1: 2 lines" })
      .querySelectorAll("polyline")[1]
      ?.getAttribute("points");
    expect(rightEndAfter).not.toEqual(rightEndBefore);
    expect(fake.strokes.find((s) => s.id === original.id)?.isDeleted).toBe(false);

    fireEvent.pointerUp(page, {
      pointerId: 1,
      pointerType: "mouse",
      clientX: 320,
      clientY: 500,
    });
    await waitFor(() => {
      expect(fake.strokes.find((s) => s.id === original.id)?.isDeleted).toBe(true);
      expect(liveStrokes(PATTERN)).toHaveLength(2);
    });
  });

  it("restores the complete line if an in-progress erase is cancelled", async () => {
    seedOwnPattern();
    const original = seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    const page = surface(1, "Erase");
    fireEvent.pointerDown(page, {
      pointerId: 3,
      pointerType: "touch",
      clientX: 250,
      clientY: 500,
    });
    expect(screen.getByRole("img", { name: "Drawings on page 1: 2 lines" })).toBeVisible();
    fireEvent.pointerCancel(page, { pointerId: 3, pointerType: "touch" });
    expect(
      screen.getByRole("img", { name: "Drawings on page 1: 1 line" }).querySelectorAll("polyline"),
    ).toHaveLength(1);
    expect(fake.strokes.find((s) => s.id === original.id)?.isDeleted).toBe(false);
    expect(screen.queryByTestId("eraser-brush-outline")).not.toBeInTheDocument();
  });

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

    await waitFor(() => {
      expect(fake.strokes.find((s) => s.id === top.id)?.isDeleted).toBe(true);
    });
    const visible = liveStrokes(PATTERN);
    expect(visible).toHaveLength(3);
    expect(visible.some((line) => line.id === bottom.id)).toBe(true);
    const pieces = visible.filter((line) => line.id !== bottom.id);
    expect(pieces.every((line) => line.color === top.color && line.width === top.width)).toBe(true);
    expect(pieces[0]?.points[0]).toEqual([0.1, 0.1]);
    expect(pieces[1]?.points.at(-1)).toEqual([0.9, 0.1]);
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
      expect(liveStrokes(PATTERN)).toHaveLength(2);
    });
    expect(liveStrokes(PATTERN)[0]?.points[0]).toEqual([0.1, 0.5]);
    expect(liveStrokes(PATTERN)[1]?.points.at(-1)).toEqual([0.9, 0.5]);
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
      http.post(`${STROKES_URL}/batch`, () =>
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
    await user.click(screen.getByRole("button", { name: "Colours" }));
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
      expect(liveStrokes(PATTERN)).toHaveLength(4);
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByRole("img", { name: "Drawings on page 1: 2 lines" })).toBeVisible();
    expect(liveStrokes(PATTERN)).toHaveLength(2);
  });

  it("redoes an undone stroke and clears Redo after a new edit", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await stroke(user, surface(1), [
      [10, 10],
      [60, 60],
    ]);
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(0);
    });
    await user.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(0);
    });
    await stroke(user, surface(1), [
      [20, 20],
      [50, 50],
    ]);
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    });
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
  });

  it("uses the eraser's own size slider to trim a smaller area", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    const eraserSize = screen.getByRole("slider", { name: "Eraser size" });
    fireEvent.change(eraserSize, { target: { value: "8" } });
    await stroke(user, surface(1, "Erase"), [[250, 500]]);
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(2);
    });
    const [left, right] = liveStrokes(PATTERN);
    expect(left?.points.at(-1)?.[0]).toBeCloseTo(0.49, 2);
    expect(right?.points[0]?.[0]).toBeCloseTo(0.51, 2);
    expect(eraserSize).toHaveValue("8");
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

describe("Serializing annotation edits", () => {
  it("blocks a second stroke and Undo until the first save finishes", async () => {
    seedOwnPattern();
    let releaseSave!: () => void;
    const holdSave = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    let requests = 0;
    server.use(
      http.post(STROKES_URL, async ({ params, request }) => {
        requests += 1;
        const body = (await request.json()) as {
          page_number: number;
          points: number[][];
          color: string;
          width: number;
        };
        await holdSave;
        return HttpResponse.json(seedStroke(Number(params.id), body), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await turnOnDrawing(user);
    try {
      await stroke(user, surface(1), [
        [50, 50],
        [80, 80],
      ]);
      await waitFor(() => {
        expect(requests).toBe(1);
      });
      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
      // Starting a new line while the first request is pending must not issue
      // a competing request or create a misleading local draft.
      await stroke(user, surface(1), [
        [120, 120],
        [150, 150],
      ]);
      expect(requests).toBe(1);
    } finally {
      releaseSave();
    }
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });
    expect(liveStrokes(PATTERN)).toHaveLength(1);
    expect(requests).toBe(1);
  });

  it("blocks Undo and a second erase until partial erasing is saved", async () => {
    seedOwnPattern();
    seedStroke(PATTERN, {
      points: [
        [0.1, 0.5],
        [0.9, 0.5],
      ],
    });
    let releaseErase!: () => void;
    const holdErase = new Promise<void>((resolve) => {
      releaseErase = resolve;
    });
    let requests = 0;
    server.use(
      http.post(`${STROKES_URL}/batch`, async ({ params, request }) => {
        requests += 1;
        const body = (await request.json()) as {
          erase_ids?: number[];
          create?: { page_number: number; points: number[][]; color: string; width: number }[];
        };
        await holdErase;
        for (const item of fake.strokes) {
          if (body.erase_ids?.includes(item.id)) item.isDeleted = true;
        }
        const created = (body.create ?? []).map((newStroke) =>
          seedStroke(Number(params.id), newStroke),
        );
        return HttpResponse.json({
          erased_ids: body.erase_ids ?? [],
          restored: [],
          created,
        });
      }),
    );
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await screen.findByRole("img", { name: "Drawings on page 1: 1 line" });
    await user.click(screen.getByRole("button", { name: "Eraser" }));
    try {
      await stroke(user, surface(1, "Erase"), [[250, 500]]);
      await waitFor(() => {
        expect(requests).toBe(1);
      });
      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
      await stroke(user, surface(1, "Erase"), [[300, 500]]);
      expect(requests).toBe(1);
    } finally {
      releaseErase();
    }
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(2);
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });
    expect(requests).toBe(1);
  });

  it("blocks new drawing while Undo is pending, then keeps Redo consistent", async () => {
    seedOwnPattern();
    const user = userEvent.setup();
    await turnOnDrawing(user);
    await stroke(user, surface(1), [
      [50, 50],
      [80, 80],
    ]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });
    const drawn = liveStrokes(PATTERN)[0];
    if (!drawn) throw new Error("Expected the first saved drawing.");
    let releaseUndo!: () => void;
    const holdUndo = new Promise<void>((resolve) => {
      releaseUndo = resolve;
    });
    let requests = 0;
    server.use(
      http.post(`${STROKES_URL}/batch`, async ({ request }) => {
        requests += 1;
        const body = (await request.json()) as {
          erase_ids?: number[];
          restore_ids?: number[];
        };
        await holdUndo;
        const erased = body.erase_ids ?? [];
        const restored = body.restore_ids ?? [];
        for (const item of fake.strokes) {
          if (erased.includes(item.id)) item.isDeleted = true;
          if (restored.includes(item.id)) item.isDeleted = false;
        }
        return HttpResponse.json({
          erased_ids: erased,
          restored: restored.includes(drawn.id) ? [drawn] : [],
          created: [],
        });
      }),
    );
    try {
      await user.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(requests).toBe(1);
      });
      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
      await stroke(user, surface(1), [
        [120, 120],
        [150, 150],
      ]);
      expect(liveStrokes(PATTERN)).toHaveLength(1);
    } finally {
      releaseUndo();
    }
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(0);
      expect(screen.getByRole("button", { name: "Redo" })).toBeEnabled();
    });
    expect(requests).toBe(1);
    await user.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => {
      expect(liveStrokes(PATTERN)).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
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
