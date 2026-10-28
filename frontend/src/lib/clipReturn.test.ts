import { readCameFromLibrary, readReturningToClip } from "./clipReturn";

describe("where Back to clips may return", () => {
  it("accepts library results she came from", () => {
    expect(
      readCameFromLibrary({ backToClips: { from: "/patterns?view=clips&q=Collar", clipId: 7 } }),
    ).toEqual({ from: "/patterns?view=clips&q=Collar", clipId: 7 });
  });

  it.each([
    ["an address outside the library", { backToClips: { from: "https://example.com", clipId: 7 } }],
    ["another page of the app", { backToClips: { from: "/sign-in", clipId: 7 } }],
    ["no clip", { backToClips: { from: "/patterns" } }],
    ["a clip id that is not a number", { backToClips: { from: "/patterns", clipId: "7" } }],
    ["no state at all", null],
  ])("refuses %s", (_, state) => {
    expect(readCameFromLibrary(state)).toBeNull();
  });

  it("reads which clip to bring into view, and nothing else", () => {
    expect(readReturningToClip({ focusClipId: 7 })).toBe(7);
    expect(readReturningToClip({ focusClipId: "7" })).toBeNull();
    expect(readReturningToClip({ added: "Pattern 1" })).toBeNull();
  });
});
