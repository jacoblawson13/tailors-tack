/* eslint-disable @typescript-eslint/no-non-null-assertion -- Indexed reads are bounded by pixel loops or use fixed quadrilaterals. */
import { cross, distance, validQuad, type Point, type Quad } from "./geometry";

const MAX_SIDE = 320;

function convexHull(points: Point[]) {
  const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y);
  function half(sequence: Point[]) {
    const result: Point[] = [];
    for (const point of sequence) {
      while (result.length > 1 && cross(result.at(-2)!, result.at(-1)!, point) <= 0) {
        result.pop();
      }
      result.push(point);
    }
    result.pop();
    return result;
  }
  return half(sorted).concat(half(sorted.reverse()));
}

function area(points: Point[]) {
  return (
    points.reduce((total, point, index) => {
      const next = points[(index + 1) % points.length]!;
      return total + point.x * next.y - point.y * next.x;
    }, 0) / 2
  );
}

function quadrilateral(hull: Point[]): Quad | null {
  if (hull.length < 4) return null;
  const corners = [...hull];
  // Remove the least significant bend until only the four major corners remain.
  while (corners.length > 4) {
    let remove = 0;
    let smallest = Infinity;
    corners.forEach((point, index) => {
      const previous = corners[(index + corners.length - 1) % corners.length]!;
      const next = corners[(index + 1) % corners.length]!;
      const loss = cross(previous, point, next);
      if (loss < smallest) {
        smallest = loss;
        remove = index;
      }
    });
    corners.splice(remove, 1);
  }
  const start = corners.reduce(
    (best, point, i) => (point.x + point.y < corners[best]!.x + corners[best]!.y ? i : best),
    0,
  );
  return [0, 1, 2, 3].map((offset) => corners[(start + offset) % 4]!) as Quad;
}

function edgeMask({ data, width, height }: ImageData, minimumStrength: number) {
  const edges = new Uint8Array(width * height);
  // Compare across the edge in RGB so colored paper can be detected even at equal luminance.
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      let strength = 0;
      for (let channel = 0; channel < 3; channel++) {
        const pixel = i * 4 + channel;
        const horizontal = data[pixel + 8]! - data[pixel - 8]!;
        const vertical = data[pixel + width * 8]! - data[pixel - width * 8]!;
        strength = Math.max(strength, Math.abs(horizontal) + Math.abs(vertical));
      }
      if (strength >= minimumStrength) edges[i] = Math.min(strength, 255);
    }
  }
  return edges;
}

function edgeSupport(edges: Uint8Array, width: number, height: number, a: Point, b: Point) {
  let supported = 0;
  for (let sample = 1; sample <= 20; sample++) {
    const t = sample / 21;
    const x = Math.round(a.x + (b.x - a.x) * t);
    const y = Math.round(a.y + (b.y - a.y) * t);
    let hit = false;
    for (let row = Math.max(0, y - 3); row <= Math.min(height - 1, y + 3) && !hit; row++) {
      for (let col = Math.max(0, x - 3); col <= Math.min(width - 1, x + 3); col++) {
        if (edges[row * width + col]) {
          hit = true;
          break;
        }
      }
    }
    if (hit) supported++;
  }
  return supported / 20;
}

/** Locate the center of each thick edge band, then intersect the four fitted sides. */
function refine(quad: Quad, edges: Uint8Array, width: number, height: number): Quad {
  const sides = quad.map((point, index) => {
    const next = quad[(index + 1) % 4]!;
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const length = Math.hypot(dx, dy);
    const nx = -dy / length;
    const ny = dx / length;
    const offsets: number[] = [];
    for (let sample = 1; sample <= 16; sample++) {
      const t = (sample + 1) / 19;
      let weight = 0;
      let displacement = 0;
      for (let offset = -4; offset <= 6; offset += 0.5) {
        const x = Math.round(point.x + dx * t + nx * offset);
        const y = Math.round(point.y + dy * t + ny * offset);
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const strength = edges[y * width + x]!;
        weight += strength;
        displacement += offset * strength;
      }
      if (weight) offsets.push(displacement / weight);
    }
    offsets.sort((a, b) => a - b);
    const inset = (offsets[Math.floor(offsets.length / 2)] ?? 0) + 0.45;
    return { x: point.x + nx * inset, y: point.y + ny * inset, dx, dy };
  });
  return sides.map((side, index) => {
    const previous = sides[(index + 3) % 4]!;
    const determinant = side.dx * previous.dy - side.dy * previous.dx;
    const t =
      ((previous.x - side.x) * previous.dy - (previous.y - side.y) * previous.dx) / determinant;
    return { x: side.x + t * side.dx, y: side.y + t * side.dy };
  }) as Quad;
}

function normalize(quad: Quad, width: number, height: number) {
  return quad.map(({ x, y }) => ({ x: (x + 0.5) / width, y: (y + 0.5) / height })) as Quad;
}

export function detectEdges(image: ImageData): Quad | null {
  const { width, height } = image;
  // Use the stronger edges first. A second pass can find white paper against
  // pale fabric or a light worktop without making the first pass chase noise.
  return (
    findBoundary(edgeMask(image, 45), width, height) ??
    findBoundary(edgeMask(image, 18), width, height)
  );
}

function findBoundary(edges: Uint8Array, width: number, height: number): Quad | null {
  const visited = new Uint8Array(edges.length);
  const queue = new Int32Array(edges.length);
  let best: Quad | null = null;
  let bestScore = 0;

  for (let seed = 0; seed < edges.length; seed++) {
    if (!edges[seed] || visited[seed]) continue;
    queue[0] = seed;
    visited[seed] = 1;
    let count = 1;
    // A two-pixel neighborhood bridges small breaks and diagonal segments.
    for (let head = 0; head < count; head++) {
      const i = queue[head]!;
      const x = i % width;
      const y = Math.floor(i / width);
      for (let row = Math.max(0, y - 2); row <= Math.min(height - 1, y + 2); row++) {
        for (let col = Math.max(0, x - 2); col <= Math.min(width - 1, x + 2); col++) {
          const neighbor = row * width + col;
          if (edges[neighbor] && !visited[neighbor]) {
            visited[neighbor] = 1;
            queue[count++] = neighbor;
          }
        }
      }
    }
    if (count < Math.min(width, height) * 1.4) continue;
    const points = Array.from(queue.subarray(0, count), (i) => ({
      x: i % width,
      y: Math.floor(i / width),
    }));
    const hull = convexHull(points);
    const corners = quadrilateral(hull);
    if (!corners) continue;
    const fraction = area(corners) / (width * height);
    if (fraction < 0.1 || fraction > 0.96 || area(corners) / area(hull) < 0.83) continue;
    // Frame-touching contours may be incomplete. Let the user crop those manually.
    if (corners.some(({ x, y }) => x <= 2 || y <= 2 || x >= width - 3 || y >= height - 3)) continue;
    const support = Math.min(
      ...corners.map((p, i) => edgeSupport(edges, width, height, p, corners[(i + 1) % 4]!)),
    );
    if (support < 0.7) continue;
    const score = fraction * support;
    if (score > bestScore && validQuad(normalize(corners, width, height))) {
      best = corners;
      bestScore = score;
    }
  }
  if (!best) return null;
  const fitted = normalize(refine(best, edges, width, height), width, height);
  return validQuad(fitted) ? fitted : normalize(best, width, height);
}

export function createDetector() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Image processing is unavailable in this browser.");
  return (source: CanvasImageSource, width: number, height: number) => {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    context.drawImage(source, 0, 0, w, h);
    return detectEdges(context.getImageData(0, 0, w, h));
  };
}

export function steadyDocument(previous: Quad, current: Quad) {
  return current.every((point, index) => distance(point, previous[index]!) < 0.032);
}
