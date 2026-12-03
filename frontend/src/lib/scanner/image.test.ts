import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { wholeImage } from "./geometry";
import { copyImage, encodePage, imageDataUrl, pageSize, readPhoto, renderPage } from "./image";

const pixels = new Uint8ClampedArray([
  60, 100, 140, 255, 160, 100, 40, 255, 210, 210, 210, 255, 20, 30, 40, 255,
]);

function fakeContext() {
  return {
    fillStyle: "",
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: pixels, width: 2, height: 2 }) as ImageData),
    createImageData: vi.fn(
      (width: number, height: number) =>
        ({ data: new Uint8ClampedArray(width * height * 4), width, height }) as ImageData,
    ),
    putImageData: vi.fn<(image: ImageData, x: number, y: number) => void>(),
    translate: vi.fn(),
    rotate: vi.fn(),
  };
}

describe("scanner image processing", () => {
  const context = fakeContext();

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => context as unknown as CanvasRenderingContext2D,
    );
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("copies each photograph onto a white canvas, downscaling oversized sources", () => {
    const source = document.createElement("canvas");
    const image = copyImage(source, 6400, 4800);
    expect(image.width).toBe(3200);
    expect(image.height).toBe(2400);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 3200, 2400);
    expect(context.fillStyle).toBe("white");
    expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0, 3200, 2400);
    const tiny = copyImage(source, 0.4, 0.2);
    expect(tiny.width).toBe(1);
    expect(tiny.height).toBe(1);
  });

  it("reports a missing 2D canvas context instead of returning a blank image", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(() => copyImage(document.createElement("canvas"), 100, 50)).toThrow(
      "Couldn’t load the image.",
    );
  });

  it("computes cropped page dimensions and respects the output limit", () => {
    const source = document.createElement("canvas");
    source.width = 1200;
    source.height = 1800;
    const original = pageSize(source, wholeImage);
    expect(original.width).toBe(1200);
    expect(original.height).toBe(1800);
    expect(original.pixelCorners[2]).toEqual({ x: 1200, y: 1800 });
    const limited = pageSize(source, wholeImage, 500);
    expect(limited.width).toBeLessThanOrEqual(500);
    expect(limited.height).toBeLessThanOrEqual(500);
  });

  it("preserves unfiltered color channels and an opaque alpha channel", () => {
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 2;
    const rendered = renderPage(source, wholeImage, 0, "color", false);
    expect(rendered.width).toBe(2);
    expect(rendered.height).toBe(2);
    expect(context.putImageData).toHaveBeenCalledOnce();
    const output = context.putImageData.mock.calls[0]?.[0] as ImageData;
    expect(output.data[3]).toBe(255);
    expect(output.data[7]).toBe(255);
    expect([...output.data].some((value) => value !== 0)).toBe(true);
  });

  it("converts pixels to grayscale or thresholded monochrome when selected", () => {
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 2;
    renderPage(source, wholeImage, 0, "gray", false);
    const gray = context.putImageData.mock.lastCall?.[0] as ImageData;
    expect(gray.data[0]).toBe(gray.data[1]);
    expect(gray.data[1]).toBe(gray.data[2]);
    renderPage(source, wholeImage, 0, "mono", false);
    const mono = context.putImageData.mock.lastCall?.[0] as ImageData;
    expect(mono.data[0]).toBe(mono.data[1]);
    expect([0, 255]).toContain(mono.data[0]);
    expect([0, 255]).toContain(mono.data[8]);
  });

  it("applies contrast enhancement without dropping the image opacity", () => {
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 2;
    renderPage(source, wholeImage, 0, "color", true);
    const image = context.putImageData.mock.lastCall?.[0] as ImageData;
    expect(image.data[3]).toBe(255);
    expect(image.data[15]).toBe(255);
    expect(image.data[0]).not.toBeUndefined();
  });

  it.each([1, 2, 3])("rotates the scanned canvas by %s quarter turns", (turn) => {
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 2;
    const output = renderPage(source, wholeImage, turn, "color", false);
    expect(output.width).toBe(2);
    expect(output.height).toBe(2);
    expect(context.rotate).toHaveBeenCalledWith((turn * Math.PI) / 2);
    expect(context.drawImage).toHaveBeenCalled();
  });

  it("fails clearly when a scan cannot be drawn or rotated", () => {
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 2;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(() => renderPage(source, wholeImage, 0, "gray", false)).toThrow(
      "Couldn’t prepare the scan.",
    );
  });

  it("encodes a page as a JPEG, recording the output dimensions", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback) => {
        callback(blob);
      });
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    expect(await encodePage(canvas)).toEqual({ jpeg: blob, width: 640, height: 480 });
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.92);
  });

  it("rejects failed JPEG encodes instead of storing an empty page", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(null);
    });
    await expect(encodePage(document.createElement("canvas"))).rejects.toThrow(
      "Couldn’t encode the scanned page.",
    );
  });

  it("decodes native ImageBitmap photos and always closes the bitmap", async () => {
    const close = vi.fn();
    const bitmap = { width: 300, height: 200, close } as unknown as ImageBitmap;
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    const canvas = await readPhoto(new File(["image"], "image.png", { type: "image/png" }));
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(200);
    expect(close).toHaveBeenCalledOnce();
  });

  it("uses the image-element decoder if ImageBitmap decoding fails", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("unsupported")));
    class ImageFallback {
      src = "";
      naturalWidth = 42;
      naturalHeight = 84;
      decode = vi.fn().mockResolvedValue(undefined);
    }
    vi.stubGlobal("Image", ImageFallback);
    const readAsDataURL = vi.fn(function (this: FileReader) {
      Object.defineProperty(this, "result", {
        configurable: true,
        value: "data:image/png;base64,AA==",
      });
      this.dispatchEvent(new ProgressEvent("load"));
    });
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(readAsDataURL);
    const image = await readPhoto(new File(["image"], "fallback.heic"));
    expect(image.width).toBe(42);
    expect(image.height).toBe(84);
    expect(readAsDataURL).toHaveBeenCalledOnce();
  });

  it("reports a failed file read, not an unusable data URL", async () => {
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, "error", {
        configurable: true,
        value: new DOMException("read", "NotReadableError"),
      });
      this.dispatchEvent(new ProgressEvent("error"));
    });
    await expect(imageDataUrl(new Blob(["jpeg"]))).rejects.toThrow("Couldn’t read the image.");
  });

  it("rejects readers that report non-string results", async () => {
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, "result", { configurable: true, value: new ArrayBuffer(1) });
      this.dispatchEvent(new ProgressEvent("load"));
    });
    await expect(imageDataUrl(new Blob(["jpeg"]))).rejects.toThrow("Couldn’t open the image.");
  });
});
