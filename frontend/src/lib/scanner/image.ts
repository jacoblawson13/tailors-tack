/* eslint-disable @typescript-eslint/no-non-null-assertion -- Indexed reads are bounded by pixel loops or use fixed quadrilaterals. */
import { distance, pageRatio, projection, type Quad } from "./geometry";

export type ScanFilter = "color" | "gray" | "mono";

export interface ScanPage {
  jpeg: Blob;
  width: number;
  height: number;
}

const MAX_SOURCE_SIDE = 3200;
const MAX_PAGE_SIDE = 2800;

export function copyImage(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Couldn’t load the image.");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function imageDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Couldn’t open the image."));
    };
    reader.onerror = () => {
      reject(new Error("Couldn’t read the image.", { cause: reader.error }));
    };
    reader.readAsDataURL(blob);
  });
}

export async function readPhoto(file: File) {
  // ImageBitmap can decode directly from a Blob. The image element fallback
  // handles formats that Safari supports only through its normal image decoder.
  const bitmap =
    typeof createImageBitmap === "function"
      ? await createImageBitmap(file).catch(() => null)
      : null;
  if (bitmap) {
    try {
      return copyImage(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }
  const image = new Image();
  image.src = await imageDataUrl(file);
  await image.decode();
  return copyImage(image, image.naturalWidth, image.naturalHeight);
}

function applyFilter(image: ImageData, filter: ScanFilter, enhance: boolean) {
  if (filter === "color" && !enhance) return;
  const { data, width, height } = image;
  const luma = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < luma.length; i++) {
    const j = i * 4;
    const value = (77 * data[j]! + 150 * data[j + 1]! + 29 * data[j + 2]!) >> 8;
    luma[i] = value;
    histogram[value] = histogram[value]! + 1;
  }
  let low = 0;
  let high = 255;
  if (enhance) {
    const tail = luma.length * 0.025;
    for (let count = 0; low < 255 && count + histogram[low]! < tail; low++)
      count += histogram[low]!;
    for (let count = 0; high > 0 && count + histogram[high]! < tail; high--)
      count += histogram[high]!;
  }
  const gain = high - low > 35 ? Math.min(1.8, 255 / (high - low)) : 1;
  if (gain === 1) low = 0;
  for (let i = 0; i < luma.length; i++) {
    const value = luma[i]!;
    let sharpen = 0;
    const x = i % width;
    if (enhance && x > 0 && x < width - 1 && i >= width && i < luma.length - width) {
      sharpen =
        0.5 * (value - (luma[i - 1]! + luma[i + 1]! + luma[i - width]! + luma[i + width]!) / 4);
    }
    const adjusted = (value - low + sharpen) * gain;
    const gray = filter === "mono" ? (adjusted >= 165 ? 255 : 0) : adjusted;
    for (let channel = 0; channel < 3; channel++) {
      const j = i * 4 + channel;
      data[j] = filter === "color" ? data[j]! + adjusted - value : gray;
    }
  }
}

export function pageSize(source: HTMLCanvasElement, corners: Quad, maxSide = MAX_PAGE_SIDE) {
  const pixelCorners = corners.map(({ x, y }) => ({
    x: x * source.width,
    y: y * source.height,
  })) as Quad;
  const [tl, tr, br, bl] = pixelCorners;
  const ratio = pageRatio(pixelCorners, source.width, source.height);
  const longest = Math.min(
    maxSide,
    Math.max((distance(tl, tr) + distance(bl, br)) / 2, (distance(tl, bl) + distance(tr, br)) / 2),
  );
  return {
    width: Math.max(2, Math.round(longest * Math.min(1, ratio))),
    height: Math.max(2, Math.round(longest * Math.min(1, 1 / ratio))),
    pixelCorners,
  };
}

export function renderPage(
  source: HTMLCanvasElement,
  corners: Quad,
  turn: number,
  filter: ScanFilter,
  enhance: boolean,
  maxSide = MAX_PAGE_SIDE,
) {
  const { width, height, pixelCorners } = pageSize(source, corners, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const sourceContext = source.getContext("2d");
  if (!context || !sourceContext) throw new Error("Couldn’t prepare the scan.");
  const input = sourceContext.getImageData(0, 0, source.width, source.height).data;
  const output = context.createImageData(width, height);
  const matrix = projection(pixelCorners);
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const denominator = 1 + matrix.g * u + matrix.h * v;
      const sx = Math.min(
        source.width - 1,
        Math.max(0, (matrix.a * u + matrix.b * v + matrix.c) / denominator - 0.5),
      );
      const sy = Math.min(
        source.height - 1,
        Math.max(0, (matrix.d * u + matrix.e * v + matrix.f) / denominator - 0.5),
      );
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const dx = sx - ix;
      const dy = sy - iy;
      const top = (iy * source.width + ix) * 4;
      const bottom = top + (iy < source.height - 1 ? source.width * 4 : 0);
      const next = ix < source.width - 1 ? 4 : 0;
      const dest = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const a = input[top + channel]! * (1 - dx) + input[top + next + channel]! * dx;
        const b = input[bottom + channel]! * (1 - dx) + input[bottom + next + channel]! * dx;
        output.data[dest + channel] = a * (1 - dy) + b * dy;
      }
      output.data[dest + 3] = 255;
    }
  }
  applyFilter(output, filter, enhance);
  context.putImageData(output, 0, 0);
  if (turn === 0) return canvas;

  const rotated = document.createElement("canvas");
  rotated.width = turn % 2 ? height : width;
  rotated.height = turn % 2 ? width : height;
  const rotation = rotated.getContext("2d");
  if (!rotation) throw new Error("Couldn’t rotate the scan.");
  rotation.translate(rotated.width / 2, rotated.height / 2);
  rotation.rotate((turn * Math.PI) / 2);
  rotation.drawImage(canvas, -width / 2, -height / 2);
  return rotated;
}

export async function encodePage(canvas: HTMLCanvasElement): Promise<ScanPage> {
  const jpeg = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Couldn’t encode the scanned page."));
      },
      "image/jpeg",
      0.92,
    );
  });
  return { jpeg, width: canvas.width, height: canvas.height };
}
