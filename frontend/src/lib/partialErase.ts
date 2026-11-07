import { MAX_POINTS, type Point, type Size } from "./strokes";

/** Exact intersections of a line segment with a circular eraser mark. */
type Interval = [number, number];
const EPSILON = 1e-9;

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function touchedInterval(
  a: Point,
  b: Point,
  center: Point,
  radius: number,
  size: Size,
): Interval | null {
  const dx = (b[0] - a[0]) * size.width;
  const dy = (b[1] - a[1]) * size.height;
  const fx = (a[0] - center[0]) * size.width;
  const fy = (a[1] - center[1]) * size.height;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= EPSILON) return fx * fx + fy * fy <= radius * radius ? [0, 1] : null;
  const bTerm = 2 * (fx * dx + fy * dy);
  const cTerm = fx * fx + fy * fy - radius * radius;
  const discriminant = bTerm * bTerm - 4 * lengthSquared * cTerm;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  const start = Math.max(0, (-bTerm - root) / (2 * lengthSquared));
  const end = Math.min(1, (-bTerm + root) / (2 * lengthSquared));
  return start < end ? [start, end] : null;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  const ordered = intervals.sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const interval of ordered) {
    const previous = merged.at(-1);
    if (previous && interval[0] <= previous[1] + EPSILON) {
      previous[1] = Math.max(previous[1], interval[1]);
    } else {
      merged.push([...interval]);
    }
  }
  return merged;
}

/**
 * Cut only the parts of a stroke touched by the eraser's circular brush.
 * A null result means the stroke wasn't touched. Surviving fragments stay
 * in page-normalized coordinates and keep the original style.
 */
export function partialErase(
  points: Point[],
  strokeWidth: number,
  eraserPath: Point[],
  eraserRadiusPx: number,
  size: Size,
): Point[][] | null {
  if (points.length === 0 || eraserPath.length === 0 || size.width <= 0 || size.height <= 0) {
    return null;
  }
  const radius = eraserRadiusPx + (strokeWidth * size.width) / 2;
  if (points.length === 1) {
    const [point] = points;
    if (!point) return null;
    return eraserPath.some(
      (center) =>
        Math.hypot((point[0] - center[0]) * size.width, (point[1] - center[1]) * size.height) <=
        radius,
    )
      ? []
      : null;
  }

  const pieces: Point[][] = [];
  let active: Point[] = [];
  let changed = false;
  const finish = () => {
    if (active.length > 0) pieces.push(active);
    active = [];
  };
  const append = (point: Point) => {
    const previous = active.at(-1);
    if (
      !previous ||
      Math.abs(previous[0] - point[0]) > EPSILON ||
      Math.abs(previous[1] - point[1]) > EPSILON
    ) {
      active.push(point);
    }
  };

  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (!a || !b) continue;
    const intervals = mergeIntervals(
      eraserPath.flatMap((center) => {
        const cut = touchedInterval(a, b, center, radius, size);
        return cut ? [cut] : [];
      }),
    );
    if (intervals.length > 0) changed = true;
    let cursor = 0;
    for (const [start, end] of intervals) {
      if (start > cursor + EPSILON) {
        append(lerp(a, b, cursor));
        append(lerp(a, b, start));
        finish();
      } else {
        finish();
      }
      cursor = Math.max(cursor, end);
    }
    if (cursor < 1 - EPSILON) {
      append(lerp(a, b, cursor));
      append(b);
    } else {
      finish();
    }
  }
  finish();
  if (!changed) return null;
  if (pieces.length > 100 || pieces.some((piece) => piece.length > MAX_POINTS)) {
    throw new Error("This erase would create too many small strokes. Try a shorter sweep.");
  }
  return pieces;
}
