import { FIT_WIDTH, levelForZoom, nextZoomLevel, zoomAtLevel } from "./readerZoom";

describe("reader zoom", () => {
  it("preserves every existing integer zoom preference and fit-width level", () => {
    expect(zoomAtLevel(FIT_WIDTH)).toBe(1);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(zoomAtLevel)).toEqual([0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]);
  });

  it("converts fractional zoom into a restorable level", () => {
    const level = levelForZoom(1.125);
    expect(level).toBeCloseTo(2.5);
    expect(zoomAtLevel(level)).toBeCloseTo(1.125);
  });

  it("clamps gestures to 50% through 300%", () => {
    expect(levelForZoom(0.1)).toBe(0);
    expect(levelForZoom(4)).toBe(7);
    expect(zoomAtLevel(-20)).toBe(0.5);
    expect(zoomAtLevel(20)).toBe(3);
  });

  it("moves to the adjacent preset after an in-between pinch", () => {
    expect(nextZoomLevel(2.5, -1)).toBe(2);
    expect(nextZoomLevel(2.5, 1)).toBe(3);
    expect(nextZoomLevel(2, -1)).toBe(1);
    expect(nextZoomLevel(2, 1)).toBe(3);
    expect(nextZoomLevel(0, -1)).toBe(0);
    expect(nextZoomLevel(7, 1)).toBe(7);
  });
});
