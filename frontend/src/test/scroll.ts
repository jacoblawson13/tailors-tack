/**
 * jsdom has no layout, so it has no scrolling either. The viewer asks the browser to
 * scroll with `scrollIntoView`; tests read this spy's `mock.contexts` to see which
 * elements it asked for.
 */
export const scrollIntoView = vi.fn<(this: Element, options?: ScrollIntoViewOptions) => void>();

export function installScrollIntoView(): void {
  Element.prototype.scrollIntoView = scrollIntoView;
}
