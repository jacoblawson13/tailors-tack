/**
 * jsdom has no layout, so it has no IntersectionObserver. This stand-in plays the
 * browser's part: "near the screen" observers (positive margins) see every
 * element at once, and "middle of the screen" observers (negative margins) see
 * nothing until a test scrolls with `scrollMiddleTo`.
 *
 * Like a real browser, an observer that starts watching after a scroll reports
 * where things are now. Without that, a test that scrolled before the viewer had
 * set up its observers would lose the scroll, and pass or fail on timing.
 */
import { act } from "@testing-library/react";

const observers = new Set<FakeIntersectionObserver>();
// The element crossing the middle of the screen, if a test has scrolled to one.
let middle: Element | null = null;

class FakeIntersectionObserver {
  readonly elements = new Set<Element>();
  readonly shrinksScreen: boolean;
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.callback = callback;
    this.shrinksScreen = (options.rootMargin ?? "").trim().startsWith("-");
    observers.add(this);
  }

  observe(element: Element): void {
    this.elements.add(element);
    this.report(element, this.shrinksScreen ? element === middle : true);
  }

  unobserve(element: Element): void {
    this.elements.delete(element);
  }

  disconnect(): void {
    this.elements.clear();
    observers.delete(this);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  report(element: Element, isIntersecting: boolean): void {
    const entry = { target: element, isIntersecting } as IntersectionObserverEntry;
    this.callback([entry], this as unknown as IntersectionObserver);
  }
}

export function installIntersectionObserver(): void {
  globalThis.IntersectionObserver =
    FakeIntersectionObserver as unknown as typeof IntersectionObserver;
}

/** Scroll so that `element` crosses the middle of the screen and nothing else does. */
export function scrollMiddleTo(element: Element): void {
  middle = element;
  act(() => {
    for (const observer of observers) {
      if (!observer.shrinksScreen) continue;
      for (const observed of observer.elements) observer.report(observed, observed === element);
    }
  });
}

/** Back to the top of the page, with nothing crossing the middle. */
export function resetScroll(): void {
  middle = null;
}
