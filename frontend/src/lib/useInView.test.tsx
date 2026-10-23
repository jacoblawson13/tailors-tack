import { act, renderHook, waitFor } from "@testing-library/react";

import { scrollMiddleTo } from "../test/intersectionObserver";
import { useInView } from "./useInView";

describe("viewport awareness for PDF pages", () => {
  it("stays false without a mounted element", () => {
    const { result } = renderHook(() => useInView({ current: null }, "100% 0px"));
    expect(result.current).toBe(false);
  });

  it("marks a nearby PDF page as visible", async () => {
    const element = document.createElement("div");
    const { result } = renderHook(() => useInView({ current: element }, "100% 0px"));
    await waitFor(() => {
      expect(result.current).toBe(true);
    });
  });

  it("tracks which PDF page crosses the center of the screen", async () => {
    const element = document.createElement("div");
    const { result } = renderHook(() => useInView({ current: element }, "-50% 0px"));
    expect(result.current).toBe(false);
    scrollMiddleTo(element);
    await waitFor(() => {
      expect(result.current).toBe(true);
    });
  });

  it("keeps the last visibility state when the browser reports no entries", () => {
    const notification: { current?: IntersectionObserverCallback } = {};
    const observe = vi.fn();
    const disconnect = vi.fn();
    class ControlledObserver {
      readonly observe = observe;
      readonly disconnect = disconnect;
      constructor(callback: IntersectionObserverCallback) {
        notification.current = callback;
      }
    }

    vi.stubGlobal("IntersectionObserver", ControlledObserver);
    try {
      const element = document.createElement("div");
      const ref = { current: element };
      const { result, unmount } = renderHook(() => useInView(ref, "-50% 0px"));
      const notify = notification.current;
      if (!notify) throw new Error("No intersection observer was initialized");
      expect(observe).toHaveBeenCalledWith(element);

      act(() => {
        notify([], {} as IntersectionObserver);
      });
      expect(result.current).toBe(false);

      act(() => {
        notify([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
      expect(result.current).toBe(true);

      act(() => {
        notify([], {} as IntersectionObserver);
      });
      expect(result.current).toBe(true);
      unmount();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
