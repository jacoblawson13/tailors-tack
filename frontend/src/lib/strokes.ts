/**
 * Geometry for lines drawn on a page. A point is [x, y] as fractions of the page's
 * width and height (0 to 1, from the top-left corner), the same as the API stores.
 */

export type Point = [number, number];

/** The pixel size of the page on screen, for measuring real distances. */
export interface Size {
  width: number;
  height: number;
}

/** The API refuses longer lines; the pen stops adding points at this many. */
export const MAX_POINTS = 10_000;

// Points closer than this to the last one, in screen pixels, add nothing you can see
// and only make the line bigger to save.
const MIN_GAP_PX = 1;

// Five decimals is a hundredth of a pixel even on a page zoomed to 300%.
const round = (n: number) => Math.round(n * 1e5) / 1e5;
const clamp = (n: number) => Math.min(Math.max(n, 0), 1);

/** The pointer's position on the page as a point, kept inside the page. */
export function toPoint(clientX: number, clientY: number, bounds: DOMRect): Point | null {
  if (bounds.width === 0 || bounds.height === 0) return null;
  return [
    round(clamp((clientX - bounds.left) / bounds.width)),
    round(clamp((clientY - bounds.top) / bounds.height)),
  ];
}

/** `points` with `point` added, unless it is too close to the last one or the line is full. */
export function extendLine(points: Point[], point: Point, size: Size): Point[] {
  const last = points.at(-1);
  if (points.length >= MAX_POINTS) return points;
  if (last && distancePx(last, point, size) < MIN_GAP_PX) return points;
  return [...points, point];
}

function distancePx(a: Point, b: Point, size: Size): number {
  return Math.hypot((a[0] - b[0]) * size.width, (a[1] - b[1]) * size.height);
}

/** Distance in pixels from `p` to the segment from `a` to `b`. */
function distanceToSegmentPx(p: Point, a: Point, b: Point, size: Size): number {
  const [px, py] = [p[0] * size.width, p[1] * size.height];
  const [ax, ay] = [a[0] * size.width, a[1] * size.height];
  const [bx, by] = [b[0] * size.width, b[1] * size.height];
  const [dx, dy] = [bx - ax, by - ay];
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / lengthSquared, 0), 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Whether the eraser, a circle of `radiusPx` around `at`, touches the line.
 * The line's own thickness counts, so a thick line is easier to hit.
 */
export function touchesLine(
  at: Point,
  radiusPx: number,
  line: { points: Point[]; width: number },
  size: Size,
): boolean {
  const reach = radiusPx + (line.width * size.width) / 2;
  const [first, ...rest] = line.points;
  if (!first) return false;
  if (rest.length === 0) return distancePx(at, first, size) <= reach;
  let previous = first;
  for (const point of rest) {
    if (distanceToSegmentPx(at, previous, point, size) <= reach) return true;
    previous = point;
  }
  return false;
}

/**
 * The points along the path from `from` to `to`, no more than `stepPx` apart, ending
 * at `to`. A fast sweep of the eraser reports positions far apart; this fills the
 * gap so a line it crossed between two reports is still caught.
 */
export function pathBetween(from: Point, to: Point, stepPx: number, size: Size): Point[] {
  const steps = Math.max(Math.ceil(distancePx(from, to, size) / stepPx), 1);
  return Array.from({ length: steps }, (_, i): Point => {
    const t = (i + 1) / steps;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}
