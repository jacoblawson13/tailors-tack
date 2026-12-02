/* eslint-disable @typescript-eslint/no-non-null-assertion -- Indexed reads are bounded by pixel loops or use fixed quadrilaterals. */
export interface Point {
  x: number;
  y: number;
}

export type Quad = [Point, Point, Point, Point];

export const wholeImage: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function validQuad(quad: Quad) {
  return quad.every(
    (point, index) => cross(point, quad[(index + 1) % 4]!, quad[(index + 2) % 4]!) > 0.001,
  );
}

export function moveCorner(quad: Quad, index: number, point: Point): Quad {
  const next: Quad = [...quad];
  next[index] = {
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  };
  return validQuad(next) ? next : quad;
}

/** Map output coordinates on the unit square to the four source corners. */
export function projection([a, b, c, d]: Quad) {
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const dx = a.x - b.x + c.x - d.x;
  const dy = a.y - b.y + c.y - d.y;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (dx * dy2 - dx2 * dy) / determinant;
  const h = (dx1 * dy - dx * dy1) / determinant;
  return {
    a: b.x - a.x + g * b.x,
    b: d.x - a.x + h * d.x,
    c: a.x,
    d: b.y - a.y + g * b.y,
    e: d.y - a.y + h * d.y,
    f: a.y,
    g,
    h,
  };
}

/** Estimate the true sheet ratio using orthogonal sides and a centered camera. */
export function pageRatio(corners: Quad, sourceWidth: number, sourceHeight: number) {
  const [tl, tr, br, bl] = corners;
  const measured = (distance(tl, tr) + distance(bl, br)) / (distance(tl, bl) + distance(tr, br));
  const { a, b, d, e, g, h } = projection(corners);
  if (Math.abs(g * h) < 0.001) return measured;

  const ax = a - (sourceWidth / 2) * g;
  const ay = d - (sourceHeight / 2) * g;
  const bx = b - (sourceWidth / 2) * h;
  const by = e - (sourceHeight / 2) * h;
  const focalSquared = -(ax * bx + ay * by) / (g * h);
  const extent = Math.max(sourceWidth, sourceHeight);
  if (focalSquared < (extent * 0.45) ** 2 || focalSquared > (extent * 4) ** 2) return measured;

  return (
    Math.hypot(ax, ay, Math.sqrt(focalSquared) * g) /
    Math.hypot(bx, by, Math.sqrt(focalSquared) * h)
  );
}
