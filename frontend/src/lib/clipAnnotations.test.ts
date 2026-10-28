import { paintClipAnnotations } from "./clipAnnotations";
import { seedClip } from "../test/handlers";

function canvasWithInkContext() {
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 200;
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    lineWidth: 0,
    strokeStyle: "",
    fillStyle: "",
    lineCap: "butt",
    lineJoin: "miter",
  };
  const getContext = vi.fn(() => context);
  Object.defineProperty(canvas, "getContext", {
    configurable: true,
    value: getContext,
  });
  return { canvas, context, getContext };
}

const region = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };

describe("painting annotations onto saved PDF clips", () => {
  it("leaves a plain clip untouched without creating a canvas context", () => {
    const { canvas, getContext } = canvasWithInkContext();
    paintClipAnnotations(canvas, seedClip(2, { ...region }));
    expect(getContext).not.toHaveBeenCalled();
  });

  it.each(["width", "height"] as const)(
    "does not paint a zero-%s canvas even when the clip has saved strokes",
    (dimension) => {
      const { canvas, getContext } = canvasWithInkContext();
      canvas[dimension] = 0;
      paintClipAnnotations(
        canvas,
        seedClip(2, {
          ...region,
          annotation_strokes: [{ points: [[0.5, 0.5]], color: "#123456", width: 0.004 }],
        }),
      );
      expect(getContext).not.toHaveBeenCalled();
    },
  );

  it("maps page-normalized points into the cropped canvas and scales pen thickness", () => {
    const { canvas, context } = canvasWithInkContext();
    const clip = seedClip(2, {
      ...region,
      annotation_strokes: [
        {
          points: [
            [0.5, 0.5],
            [0.75, 0.6],
          ],
          color: "#123456",
          width: 0.01,
        },
      ],
    });
    paintClipAnnotations(canvas, clip);

    expect(context.rect).toHaveBeenCalledWith(0, 0, 400, 200);
    expect(context.clip).toHaveBeenCalledOnce();
    expect(context.moveTo).toHaveBeenCalledWith(200, 100);
    expect(context.lineTo).toHaveBeenCalledWith(400, 140);
    expect(context.lineWidth).toBe(8);
    expect(context.strokeStyle).toBe("#123456");
    expect(context.lineCap).toBe("round");
    expect(context.lineJoin).toBe("round");
    expect(context.stroke).toHaveBeenCalledOnce();
    expect(context.restore).toHaveBeenCalledOnce();
  });

  it("preserves drawing order and draws one-point strokes as colored dots", () => {
    const { canvas, context } = canvasWithInkContext();
    const clip = seedClip(2, {
      ...region,
      annotation_strokes: [
        {
          points: [
            [0.5, 0.5],
            [0.6, 0.6],
          ],
          color: "#ff0000",
          width: 0.004,
        },
        { points: [[0.26, 0.27]], color: "#00ff00", width: 0.01 },
      ],
    });
    paintClipAnnotations(canvas, clip);
    expect(context.stroke).toHaveBeenCalledOnce();
    expect(context.arc).toHaveBeenCalledWith(
      expect.closeTo(8, 10),
      expect.closeTo(8, 10),
      4,
      0,
      2 * Math.PI,
    );
    expect(context.fillStyle).toBe("#00ff00");
    expect(context.fill).toHaveBeenCalledOnce();
  });

  it("clips lines that cross the selection edge instead of discarding them", () => {
    const { canvas, context } = canvasWithInkContext();
    paintClipAnnotations(
      canvas,
      seedClip(2, {
        ...region,
        annotation_strokes: [
          {
            points: [
              [0, 0],
              [1, 1],
            ],
            color: "#111111",
            width: 0.003,
          },
        ],
      }),
    );
    expect(context.moveTo).toHaveBeenCalledWith(-200, -100);
    expect(context.lineTo).toHaveBeenCalledWith(600, 300);
    expect(context.clip).toHaveBeenCalledOnce();
  });

  it("renders the same relative stroke with a higher resolution canvas", () => {
    const { canvas, context } = canvasWithInkContext();
    canvas.width = 800;
    canvas.height = 400;
    paintClipAnnotations(
      canvas,
      seedClip(2, {
        ...region,
        annotation_strokes: [{ points: [[0.5, 0.5]], color: "#112233", width: 0.01 }],
      }),
    );
    expect(context.arc).toHaveBeenCalledWith(400, 200, 8, 0, 2 * Math.PI);
  });

  it("ignores empty strokes but still restores the canvas state", () => {
    const { canvas, context } = canvasWithInkContext();
    paintClipAnnotations(
      canvas,
      seedClip(2, {
        ...region,
        annotation_strokes: [{ points: [], color: "#112233", width: 0.003 }],
      }),
    );
    expect(context.stroke).not.toHaveBeenCalled();
    expect(context.fill).not.toHaveBeenCalled();
    expect(context.restore).toHaveBeenCalledOnce();
  });

  it("rejects an unavailable canvas context instead of silently dropping ink", () => {
    const { canvas } = canvasWithInkContext();
    Object.defineProperty(canvas, "getContext", { value: () => null });
    expect(() => {
      paintClipAnnotations(
        canvas,
        seedClip(2, {
          ...region,
          annotation_strokes: [{ points: [[0.5, 0.5]], color: "#aa00bb", width: 0.005 }],
        }),
      );
    }).toThrow("The canvas cannot display saved drawings.");
  });
});
