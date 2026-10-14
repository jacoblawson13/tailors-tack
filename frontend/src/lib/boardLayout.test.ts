import {
  boardSize,
  clipSize,
  layoutBoard,
  MAX_RESIZE,
  MAX_SIDE,
  MIN_SIDE,
  resizeTo,
  ROW_WIDTH,
} from "./boardLayout";

const LETTER = { width: 612, height: 792 };

describe("clipSize", () => {
  it("draws a clip at its printed size: 96 CSS pixels to the inch", () => {
    // A quarter of a Letter page's width is 2.125 inches; a quarter of its height, 2.75.
    expect(clipSize({ width: 0.25, height: 0.25 }, LETTER)).toEqual({ width: 204, height: 264 });
  });

  it("shrinks a clip bigger than the screen to fit, keeping its shape", () => {
    // A whole Letter page is 816 by 1056 pixels.
    expect(clipSize({ width: 1, height: 1 }, LETTER)).toEqual({ width: 556, height: MAX_SIDE });
  });

  it("enlarges a tiny clip so it can be grabbed, keeping its shape", () => {
    // 0.05 of the width is 40.8 pixels; 0.025 of the height, 26.4.
    expect(clipSize({ width: 0.05, height: 0.025 }, LETTER)).toEqual({
      width: MIN_SIDE,
      height: 62,
    });
  });
});

describe("resizeTo", () => {
  const PRINTED = { width: 400, height: 200 };

  it("keeps the clip's shape at the width she picks", () => {
    expect(resizeTo(PRINTED, 600)).toEqual({ width: 600, height: 300 });
  });

  it("stops at MAX_RESIZE and MIN_SIDE on the longer side", () => {
    expect(resizeTo(PRINTED, 5000)).toEqual({ width: MAX_RESIZE, height: 800 });
    expect(resizeTo({ width: 100, height: 400 }, 10)).toEqual({ width: 24, height: MIN_SIDE });
  });

  it("treats a width below zero, from dragging past the far corner, as the smallest size", () => {
    expect(resizeTo(PRINTED, -300)).toEqual({ width: MIN_SIDE, height: 48 });
  });
});

describe("layoutBoard", () => {
  it("starts a new row below the tallest clip when the next one doesn't fit", () => {
    const clips = [
      { id: 1, width: 300, height: 100 },
      { id: 2, width: 300, height: 200 },
      { id: 3, width: 300, height: 50 },
    ];

    const spots = layoutBoard(clips, new Map());

    expect(spots.get(1)).toEqual({ x: 0, y: 0 });
    expect(spots.get(2)).toEqual({ x: 324, y: 0 });
    expect(spots.get(3)).toEqual({ x: 0, y: 224 });
  });

  it("gives a clip wider than a row a row of its own", () => {
    const clips = [
      { id: 1, width: ROW_WIDTH + 100, height: 100 },
      { id: 2, width: 100, height: 100 },
    ];

    const spots = layoutBoard(clips, new Map());

    expect(spots.get(1)).toEqual({ x: 0, y: 0 });
    expect(spots.get(2)).toEqual({ x: 0, y: 124 });
  });

  it("flows unmoved clips around one she arranged, even a tall one across rows", () => {
    const clips = [
      { id: 1, width: 700, height: 400 },
      { id: 2, width: 300, height: 100 },
    ];

    const spots = layoutBoard(clips, new Map([[1, { x: 0, y: 0 }]]));

    expect(spots.get(1)).toEqual({ x: 0, y: 0 });
    expect(spots.get(2)).toEqual({ x: 0, y: 432 });
  });
});

describe("boardSize", () => {
  it("leaves room past the furthest clip to drag it further out", () => {
    expect(boardSize([{ x: 900, y: 600, width: 200, height: 100 }])).toEqual({
      width: 1100 + MAX_SIDE / 2,
      height: 700 + MAX_SIDE / 2,
    });
  });
});
