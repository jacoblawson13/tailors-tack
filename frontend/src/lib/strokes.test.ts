import { extendLine, MAX_POINTS, pathBetween, toPoint, touchesLine, type Point } from "./strokes";

// A page shown 500 pixels wide and 1000 tall: one pixel is 0.002 across, 0.001 down.
const SIZE = { width: 500, height: 1000 };
const BOUNDS = DOMRect.fromRect({ x: 100, y: 50, width: 500, height: 1000 });

describe("toPoint", () => {
  it("turns a screen position into fractions of the page", () => {
    expect(toPoint(350, 300, BOUNDS)).toEqual([0.5, 0.25]);
  });

  it("keeps a pointer that slips off the page on its edge", () => {
    expect(toPoint(0, 2000, BOUNDS)).toEqual([0, 1]);
  });

  it("gives nothing for a page with no size yet", () => {
    expect(toPoint(10, 10, DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 }))).toBeNull();
  });
});

describe("extendLine", () => {
  it("adds a point that has moved at least a pixel", () => {
    const line: Point[] = [[0.5, 0.5]];

    expect(extendLine(line, [0.502, 0.5], SIZE)).toEqual([
      [0.5, 0.5],
      [0.502, 0.5],
    ]);
  });

  it("skips a point less than a pixel from the last one", () => {
    const line: Point[] = [[0.5, 0.5]];

    expect(extendLine(line, [0.5005, 0.5005], SIZE)).toBe(line);
  });

  it("stops adding points once the line has as many as the server takes", () => {
    const full = Array.from({ length: MAX_POINTS }, (_, i): Point => [i / MAX_POINTS, 0]);

    expect(extendLine(full, [1, 1], SIZE)).toHaveLength(MAX_POINTS);
  });
});

describe("touchesLine", () => {
  // A horizontal line across the middle of the page, 2 pixels thick (0.004 of 500).
  const line = {
    points: [
      [0.2, 0.5],
      [0.8, 0.5],
    ] as Point[],
    width: 0.004,
  };

  it("touches when the eraser is within its radius plus half the line's thickness", () => {
    // 10 pixels below the line: 9 (radius) + 1 (half the thickness) reaches it.
    expect(touchesLine([0.5, 0.51], 9, line, SIZE)).toBe(true);
  });

  it("misses when the eraser is further away than that", () => {
    expect(touchesLine([0.5, 0.51], 8, line, SIZE)).toBe(false);
  });

  it("measures from the end of the line, not the infinite line through it", () => {
    // In line with the segment but 50 pixels past its right end.
    expect(touchesLine([0.9, 0.5], 20, line, SIZE)).toBe(false);
  });

  it("touches a single-point line (a dot) within reach", () => {
    const dot = { points: [[0.5, 0.5]] as Point[], width: 0.004 };

    expect(touchesLine([0.508, 0.5], 4, dot, SIZE)).toBe(true); // 4 pixels away
    expect(touchesLine([0.53, 0.5], 4, dot, SIZE)).toBe(false); // 15 pixels away
  });
});

describe("pathBetween", () => {
  it("fills a long jump with points no further apart than the step", () => {
    // 40 pixels straight down, in steps of at most 10 pixels.
    const path = pathBetween([0.5, 0.5], [0.5, 0.54], 10, SIZE);
    const pixelsDown = [500, ...path.map(([, y]) => y * 1000)];
    const gaps = pixelsDown.slice(1).map((y, i) => y - (pixelsDown[i] ?? 0));

    expect(path.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(10);
    expect(path.at(-1)).toEqual([0.5, 0.54]);
  });

  it("is just the end point for a short move", () => {
    expect(pathBetween([0.5, 0.5], [0.501, 0.5], 10, SIZE)).toEqual([[0.501, 0.5]]);
  });
});
