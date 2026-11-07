import { partialErase } from "./partialErase";
import type { Point } from "./strokes";

const size = { width: 500, height: 1000 };
const horizontal: Point[] = [
  [0.1, 0.5],
  [0.9, 0.5],
];

describe("partial eraser geometry", () => {
  it("leaves a line untouched when the brush misses it", () => {
    expect(partialErase(horizontal, 0.004, [[0.5, 0.6]], 12, size)).toBeNull();
  });

  it("cuts the middle of a line into two visible pieces", () => {
    const pieces = partialErase(horizontal, 0.004, [[0.5, 0.5]], 12, size);
    expect(pieces).toHaveLength(2);
    expect(pieces?.[0]?.[0]).toEqual([0.1, 0.5]);
    expect(pieces?.[1]?.at(-1)).toEqual([0.9, 0.5]);
    expect(pieces?.[0]?.at(-1)?.[0]).toBeCloseTo(0.474, 5);
    expect(pieces?.[1]?.[0]?.[0]).toBeCloseTo(0.526, 5);
  });

  it("removes a dot only when the eraser covers it", () => {
    expect(partialErase([[0.5, 0.5]], 0.004, [[0.5, 0.5]], 12, size)).toEqual([]);
    expect(partialErase([[0.5, 0.5]], 0.004, [[0.8, 0.5]], 12, size)).toBeNull();
  });

  it("keeps segments connected when the eraser touches a different section", () => {
    const line: Point[] = [
      [0.1, 0.4],
      [0.9, 0.4],
      [0.9, 0.8],
    ];
    const pieces = partialErase(line, 0.004, [[0.9, 0.6]], 10, size);
    expect(pieces).toHaveLength(2);
    expect(pieces?.[0]).toContainEqual([0.9, 0.4]);
    expect(pieces?.[1]?.at(-1)).toEqual([0.9, 0.8]);
  });

  it("removes an endpoint while keeping the other end", () => {
    const pieces = partialErase(horizontal, 0.004, [[0.1, 0.5]], 12, size);
    expect(pieces).toHaveLength(1);
    expect(pieces?.[0]?.[0]?.[0]).toBeGreaterThan(0.1);
    expect(pieces?.[0]?.at(-1)).toEqual([0.9, 0.5]);
  });

  it("does not produce pieces from a fully erased short stroke", () => {
    expect(
      partialErase(
        [
          [0.49, 0.5],
          [0.51, 0.5],
        ],
        0.004,
        [[0.5, 0.5]],
        20,
        size,
      ),
    ).toEqual([]);
  });
});
