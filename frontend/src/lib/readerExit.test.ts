import { clearOpenAtStart, markOpenAtStart, shouldOpenAtStart } from "./readerExit";

describe("reader starting page after an offline Leave", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  it("remembers an offline Leave until the same user explicitly saves", () => {
    expect(shouldOpenAtStart(4, 17)).toBe(false);
    markOpenAtStart(4, 17);
    expect(shouldOpenAtStart(4, 17)).toBe(true);
    clearOpenAtStart(4, 17);
    expect(shouldOpenAtStart(4, 17)).toBe(false);
  });

  it("never applies another pattern's or another account's reset", () => {
    markOpenAtStart(4, 17);
    expect(shouldOpenAtStart(4, 18)).toBe(false);
    expect(shouldOpenAtStart(5, 17)).toBe(false);
    expect(shouldOpenAtStart(undefined, 17)).toBe(false);
  });
});
