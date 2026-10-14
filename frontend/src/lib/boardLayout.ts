/**
 * Sizes and places clips on a whiteboard.
 *
 * Each clip shows at its real printed size, so small print stays readable and
 * clips keep their sizes relative to each other, like paper snips on a board.
 * Clips she has moved keep their saved spot; the rest are packed into rows, in
 * the order they were made, skipping anything she has arranged.
 */

export interface Spot {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

type Rect = Spot & Size;

/** CSS pixels per PDF point: 96 per inch on screen, 72 per inch in a PDF. */
const PX_PER_POINT = 96 / 72;
/** No clip is drawn wider or taller than this, so a huge one still fits the screen. */
export const MAX_SIDE = 720;
/** A tiny clip is drawn at least this big on its longer side, so it can be grabbed. */
export const MIN_SIDE = 96;
/** She can make a clip at most this big on its longer side. */
export const MAX_RESIZE = 1600;
/** Unmoved clips fill rows this wide: an iPad held upright. */
export const ROW_WIDTH = 760;
/** Space between unmoved clips. */
export const GAP = 24;

/**
 * How big a clip is drawn: its real printed size, scaled down to fit MAX_SIDE or
 * up to reach MIN_SIDE. `region` is in fractions of the page, `page` in points.
 */
export function clipSize(region: Size, page: Size): Size {
  const width = region.width * page.width * PX_PER_POINT;
  const height = region.height * page.height * PX_PER_POINT;
  const longer = Math.max(width, height);
  const scale = longer > MAX_SIDE ? MAX_SIDE / longer : longer < MIN_SIDE ? MIN_SIDE / longer : 1;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * A clip's size at `width` pixels wide, keeping the shape of `natural` (its printed
 * size). The longer side is kept between MIN_SIDE and MAX_RESIZE.
 */
export function resizeTo(natural: Size, width: number): Size {
  const ratio = natural.height / natural.width;
  // A drag past the opposite corner asks for a negative width: treat it as tiny.
  width = Math.max(width, 1);
  const longer = Math.max(width, width * ratio);
  const scale =
    longer > MAX_RESIZE ? MAX_RESIZE / longer : longer < MIN_SIDE ? MIN_SIDE / longer : 1;
  const clamped = width * scale;
  return { width: Math.round(clamped), height: Math.round(clamped * ratio) };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A spot for every clip: saved ones as saved, the others packed into rows around them. */
export function layoutBoard(
  clips: readonly ({ id: number } & Size)[],
  saved: ReadonlyMap<number, Spot>,
): Map<number, Spot> {
  const spots = new Map<number, Spot>();
  const taken: Rect[] = [];
  for (const clip of clips) {
    const spot = saved.get(clip.id);
    if (spot) {
      spots.set(clip.id, spot);
      taken.push({ ...spot, width: clip.width, height: clip.height });
    }
  }

  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const clip of clips) {
    if (spots.has(clip.id)) continue;
    for (;;) {
      if (x > 0 && x + clip.width > ROW_WIDTH) {
        // Next row. Always move down a little, so a tall arranged clip can't trap us.
        y += Math.max(rowHeight, GAP) + GAP;
        x = 0;
        rowHeight = 0;
      }
      const rect = { x, y, width: clip.width, height: clip.height };
      const hit = taken.find((other) => overlaps(rect, other));
      if (!hit) break;
      x = hit.x + hit.width + GAP;
    }
    spots.set(clip.id, { x, y });
    taken.push({ x, y, width: clip.width, height: clip.height });
    rowHeight = Math.max(rowHeight, clip.height);
    x += clip.width + GAP;
  }
  return spots;
}

/** How big the board must be to hold every clip, plus room to drag one further out. */
export function boardSize(rects: Iterable<Rect>): Size {
  let width = ROW_WIDTH;
  let height = MIN_SIDE * 4;
  for (const rect of rects) {
    width = Math.max(width, rect.x + rect.width + MAX_SIDE / 2);
    height = Math.max(height, rect.y + rect.height + MAX_SIDE / 2);
  }
  return { width, height };
}
