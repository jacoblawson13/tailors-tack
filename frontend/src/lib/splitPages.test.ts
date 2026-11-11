import { describe, expect, it } from "vitest";

import { preview } from "./splitPages";

describe("PDF split preview", () => {
  it("maps ascending cut points into complete adjacent page ranges", () => {
    expect(preview("points", "3, 7", 10, "replace")).toEqual({
      ranges: [
        { start: 1, end: 3 },
        { start: 4, end: 7 },
        { start: 8, end: 10 },
      ],
      error: null,
    });
  });

  it("allows overlap and omitted pages only when keeping the original", () => {
    const input = "2-5\n4-7";
    expect(preview("ranges", input, 10, "keep").error).toBeNull();
    expect(preview("ranges", input, 10, "replace").error).toContain("exactly once");
  });

  it("rejects replacement that leaves out the last page", () => {
    expect(preview("ranges", "1-3, 4-6", 8, "replace").error).toContain("final page");
  });

  it("rejects duplicate and out-of-order split points", () => {
    expect(preview("points", "2, 2", 10, "keep").error).not.toBeNull();
    expect(preview("points", "5, 3", 10, "keep").error).not.toBeNull();
    expect(preview("points", "10", 10, "keep").error).not.toBeNull();
  });

  it("rejects out-of-range and duplicate output names", () => {
    expect(preview("ranges", "1-11", 10, "keep").error).not.toBeNull();
    expect(preview("ranges", "1-3, 1-3", 10, "keep").error).not.toBeNull();
  });
});
