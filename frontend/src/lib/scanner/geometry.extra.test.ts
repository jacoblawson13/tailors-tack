import { describe, expect, it } from "vitest";

import {
  cross,
  distance,
  moveCorner,
  pageRatio,
  projection,
  validQuad,
  wholeImage,
  type Quad,
} from "./geometry";

describe("manual document corners and perspective safeguards", () => {
  it("requires four convex clockwise corners, protecting the perspective transform", () => {
    expect(validQuad(wholeImage)).toBe(true);
    expect(
      validQuad([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ]),
    ).toBe(false);
    expect(cross({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it("clamps crop handles inside the source while preserving page orientation", () => {
    const moved = moveCorner(wholeImage, 0, { x: -3, y: -1 });
    expect(moved[0]).toEqual({ x: 0, y: 0 });
    const shifted = moveCorner(wholeImage, 0, { x: 0.1, y: 0.2 });
    expect(shifted[0]).toEqual({ x: 0.1, y: 0.2 });
    expect(validQuad(shifted)).toBe(true);
    expect(moveCorner(wholeImage, 0, { x: 1, y: 1 })).toBe(wholeImage);
  });

  it("keeps the ratio of an axis-aligned page independent of source size", () => {
    const portrait: Quad = [
      { x: 0.2, y: 0.1 },
      { x: 0.8, y: 0.1 },
      { x: 0.8, y: 0.9 },
      { x: 0.2, y: 0.9 },
    ];
    expect(pageRatio(portrait, 1600, 2400)).toBeCloseTo(0.75);
  });

  it("projects the four corners of a tilted page back to the source corners", () => {
    const tilted: Quad = [
      { x: 0.1, y: 0.1 },
      { x: 0.89, y: 0.05 },
      { x: 0.79, y: 0.84 },
      { x: 0.15, y: 0.91 },
    ];
    const matrix = projection(tilted);
    for (const [index, corner] of wholeImage.entries()) {
      const denominator = 1 + matrix.g * corner.x + matrix.h * corner.y;
      const actualX = (matrix.a * corner.x + matrix.b * corner.y + matrix.c) / denominator;
      const actualY = (matrix.d * corner.x + matrix.e * corner.y + matrix.f) / denominator;
      expect(actualX).toBeCloseTo(tilted[index]?.x ?? 0);
      expect(actualY).toBeCloseTo(tilted[index]?.y ?? 0);
    }
    expect(Number.isFinite(pageRatio(tilted, 1600, 2400))).toBe(true);
    expect(pageRatio(tilted, 1600, 2400)).toBeGreaterThan(0);
  });
});
