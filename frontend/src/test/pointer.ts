/**
 * jsdom has pointer events but no layout and no pointer capture. These fill the
 * gaps the clip tool needs: a no-op setPointerCapture, and a way to give an
 * element a size and position on screen.
 */
export function installPointerCapture(): void {
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
}

/** Pretend `element` sits at (left, top) on screen, `width` by `height` pixels. */
export function placeOnScreen(
  element: Element,
  { left, top, width, height }: { left: number; top: number; width: number; height: number },
): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: left, y: top, width, height }),
  );
}
