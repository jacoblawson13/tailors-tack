import type { Clip } from "../api/client";
import type { PdfRegion } from "./pdf";

/** Draw a clip's saved ink over its PDF crop, in the PDF's actual canvas pixels.
 * All points and pen widths refer to the original page, not the clip or zoom.
 * The canvas itself clips off any portion outside the selected rectangle.
 */
export function paintClipAnnotations(canvas: HTMLCanvasElement, clip: Clip): void {
  if (!clip.annotation_strokes.length) return;
  const { x, y, width, height }: PdfRegion = clip;
  if (!canvas.width || !canvas.height) return;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The canvas cannot display saved drawings.");

  const pxPerPageWidth = canvas.width / width;
  const pxPerPageHeight = canvas.height / height;
  const horizontal = (point: number) => (point - x) * pxPerPageWidth;
  const vertical = (point: number) => (point - y) * pxPerPageHeight;

  context.save();
  try {
    context.beginPath();
    context.rect(0, 0, canvas.width, canvas.height);
    context.clip();
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of clip.annotation_strokes) {
      // The API saves each point as an exact [x, y] pair.
      const [first, ...rest] = stroke.points as [number, number][];
      if (!first) continue;
      const thickness = stroke.width * pxPerPageWidth;
      if (rest.length === 0) {
        context.beginPath();
        context.arc(horizontal(first[0]), vertical(first[1]), thickness / 2, 0, 2 * Math.PI);
        context.fillStyle = stroke.color;
        context.fill();
      } else {
        context.beginPath();
        context.moveTo(horizontal(first[0]), vertical(first[1]));
        for (const [pointX, pointY] of rest) {
          context.lineTo(horizontal(pointX), vertical(pointY));
        }
        context.lineWidth = thickness;
        context.strokeStyle = stroke.color;
        context.stroke();
      }
    }
  } finally {
    context.restore();
  }
}
