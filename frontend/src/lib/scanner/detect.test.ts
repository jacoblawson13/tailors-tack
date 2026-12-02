import { describe, expect, it } from "vitest";

import { detectEdges } from "./detect";
import { cross, moveCorner, projection, wholeImage, type Quad } from "./geometry";

const letter: Quad = [
  { x: 0.24, y: 0.16 },
  { x: 0.76, y: 0.16 },
  { x: 0.76, y: 0.84 },
  { x: 0.24, y: 0.84 },
];
const tilted: Quad = [
  { x: 0.14, y: 0.25 },
  { x: 0.75, y: 0.13 },
  { x: 0.82, y: 0.75 },
  { x: 0.22, y: 0.89 },
];

function scene(quad: Quad, marks = false) {
  const width = 300;
  const height = 300;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const point = { x: (x + 0.5) / width, y: (y + 0.5) / height };
      const inside = quad.every((pointA, index) => {
        const pointB = quad[(index + 1) % 4];
        return pointB && cross(pointA, pointB, point) >= 0;
      });
      const patternMark = marks && x > 90 && x < 210 && y > 120 && y < 180 && (x + y * 3) % 13 < 4;
      data.set(
        inside && !patternMark ? [244, 239, 218, 255] : [46, 67, 101, 255],
        (y * width + x) * 4,
      );
    }
  }
  return { data, width, height, colorSpace: "srgb" as const };
}

describe("document boundary detection", () => {
  it.each([
    ["letter", letter, false],
    ["tilted pattern with internal marks", tilted, true],
  ] as const)("finds the four exterior edges of a %s", (_label, expected, marks) => {
    const detected = detectEdges(scene(expected, marks));
    expect(detected).not.toBeNull();
    detected?.forEach(({ x, y }, index) => {
      expect(Math.abs(x - (expected[index]?.x ?? 0))).toBeLessThan(0.012);
      expect(Math.abs(y - (expected[index]?.y ?? 0))).toBeLessThan(0.012);
    });
  });

  it("finds tilted paper in a dim scene with uneven lighting", () => {
    const image = scene(tilted, true);
    for (let offset = 0; offset < image.data.length; offset += 4) {
      const light = 0.34 + (offset / image.data.length) * 0.29;
      for (let channel = 0; channel < 3; channel++) {
        const pixel = offset + channel;
        image.data[pixel] = (image.data[pixel] ?? 0) * light;
      }
    }

    const detected = detectEdges(image);
    expect(detected).not.toBeNull();
    detected?.forEach(({ x, y }, index) => {
      expect(x).toBeCloseTo(tilted[index]?.x ?? 0, 1);
      expect(y).toBeCloseTo(tilted[index]?.y ?? 0, 1);
    });
  });

  it("finds tilted paper on a worktop less than 45 levels darker", () => {
    const image = scene(tilted);
    for (let offset = 0; offset < image.data.length; offset += 4) {
      const paper = (image.data[offset] ?? 0) > 200;
      const light = Math.round((offset / image.data.length) * 14);
      image.data.set(
        [
          paper ? 228 + light : 201 + light,
          paper ? 224 + light : 197 + light,
          paper ? 215 + light : 188 + light,
          255,
        ],
        offset,
      );
    }
    const detected = detectEdges(image);
    expect(detected).not.toBeNull();
    detected?.forEach(({ x, y }, index) => {
      expect(Math.abs(x - (tilted[index]?.x ?? 0))).toBeLessThan(0.02);
      expect(Math.abs(y - (tilted[index]?.y ?? 0))).toBeLessThan(0.02);
    });
  });

  it("leaves a partially offscreen page for manual cropping", () => {
    const clipped: Quad = [
      { x: -0.1, y: 0.15 },
      { x: 0.65, y: 0.15 },
      { x: 0.65, y: 0.85 },
      { x: -0.1, y: 0.85 },
    ];
    expect(detectEdges(scene(clipped))).toBeNull();
  });

  it("leaves frame-filling photos for manual cropping", () => {
    expect(detectEdges(scene(wholeImage))).toBeNull();
  });

  it("keeps the crop convex and projects every output corner onto the original boundaries", () => {
    expect(moveCorner(tilted, 0, { x: 0.9, y: 0.8 })).toBe(tilted);
    const transform = projection(tilted);
    wholeImage.forEach(({ x, y }, index) => {
      const w = transform.g * x + transform.h * y + 1;
      expect((transform.a * x + transform.b * y + transform.c) / w).toBeCloseTo(
        tilted[index]?.x ?? 0,
        6,
      );
      expect((transform.d * x + transform.e * y + transform.f) / w).toBeCloseTo(
        tilted[index]?.y ?? 0,
        6,
      );
    });
  });
});
