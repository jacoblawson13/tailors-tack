import { describe, expect, it } from "vitest";

import { folderCover } from "./folderCover";

describe("folderCover", () => {
  it("picks the folder's Pattern file even when it was added after other files", () => {
    expect(
      folderCover([
        { id: 4, kind: "instructions" },
        { id: 9, kind: "pattern" },
      ]),
    ).toBe(9);
  });

  it("picks the oldest Pattern file when there are several", () => {
    expect(
      folderCover([
        { id: 12, kind: "pattern" },
        { id: 7, kind: "pattern" },
      ]),
    ).toBe(7);
  });

  it("falls back to the oldest file when none is a Pattern file", () => {
    expect(
      folderCover([
        { id: 8, kind: "projector_file" },
        { id: 3, kind: "instructions" },
      ]),
    ).toBe(3);
  });

  it("has no cover for a folder with no files", () => {
    expect(folderCover([])).toBeUndefined();
  });
});
