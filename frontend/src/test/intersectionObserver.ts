/**
 * jsdom has no layout, so it has no IntersectionObserver. This stand-in plays the
 * browser's part: "near the screen" observers (positive margins) see every
 * element at once, and "middle of the screen" observers (negative margins) see
 * nothing until a test scrolls with `scrollMiddleTo`.
 */
import { act } from "@testing-library/react";

const observers = new Set<FakeIntersectionObserver>();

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
    this.report(element, !this.shrinksScreen);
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
  act(() => {
    for (const observer of observers) {
      if (!observer.shrinksScreen) continue;
      for (const observed of observer.elements) observer.report(observed, observed === element);
    }
  });
}
