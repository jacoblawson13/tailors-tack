import { samplePdfColor } from "./pdfColorSample";

function canvasPixel(
  color: number[],
  { width = 1200, height = 2400 }: { width?: number; height?: number } = {},
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  Object.defineProperty(canvas, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ left: 10, top: 20, right: 310, bottom: 620, width: 300, height: 600 }),
  });
  const getImageData = vi.fn(() => ({ data: Uint8ClampedArray.from(color) }));
  Object.defineProperty(canvas, "getContext", {
    configurable: true,
    value: () => ({ getImageData }),
  });
  return { canvas, getImageData };
}

describe("Sampling a colour from a PDF's rendered canvas", () => {
  it("scales screen coordinates to canvas pixels, including retina resolution", () => {
    const { canvas, getImageData } = canvasPixel([12, 52, 160, 255]);
    expect(samplePdfColor(canvas, 160, 320)).toBe("#0c34a0");
    expect(getImageData).toHaveBeenCalledWith(600, 1200, 1, 1);
  });

  it("composites translucent pixels against white paper", () => {
    const { canvas } = canvasPixel([0, 0, 0, 128]);
    expect(samplePdfColor(canvas, 100, 200)).toBe("#7f7f7f");
  });

  it("refuses sampling outside the page, from empty pixels, or before render", () => {
    const { canvas, getImageData } = canvasPixel([20, 30, 40, 0]);
    expect(samplePdfColor(canvas, 5, 200)).toBeNull();
    expect(samplePdfColor(canvas, 310, 200)).toBeNull();
    expect(getImageData).not.toHaveBeenCalled();
    expect(samplePdfColor(canvas, 100, 200)).toBeNull();
    canvas.width = 0;
    expect(samplePdfColor(canvas, 100, 200)).toBeNull();
    expect(samplePdfColor(null, 100, 200)).toBeNull();
  });

  it("handles a restricted canvas or unavailable drawing context without crashing", () => {
    const { canvas } = canvasPixel([10, 20, 30, 255]);
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: () => {
        throw new DOMException("Tainted canvas", "SecurityError");
      },
    });
    expect(samplePdfColor(canvas, 100, 200)).toBeNull();
    Object.defineProperty(canvas, "getContext", { configurable: true, value: () => null });
    expect(samplePdfColor(canvas, 100, 200)).toBeNull();
  });
});
