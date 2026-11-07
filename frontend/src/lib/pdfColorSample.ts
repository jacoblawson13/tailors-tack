/** Read a PDF page's underlying pixels (not the annotation SVG). */
export function samplePdfColor(
  canvas: HTMLCanvasElement | null,
  clientX: number,
  clientY: number,
): string | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  const rect = canvas.getBoundingClientRect();
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    clientX < rect.left ||
    clientY < rect.top ||
    clientX >= rect.right ||
    clientY >= rect.bottom
  ) {
    return null;
  }

  const x = Math.min(
    canvas.width - 1,
    Math.floor(((clientX - rect.left) / rect.width) * canvas.width),
  );
  const y = Math.min(
    canvas.height - 1,
    Math.floor(((clientY - rect.top) / rect.height) * canvas.height),
  );
  try {
    const context = canvas.getContext("2d");
    if (!context) return null;
    const pixels = context.getImageData(x, y, 1, 1).data;
    const alpha = (pixels[3] ?? 0) / 255;
    if (alpha === 0) return null;
    // A semitransparent pixel is composited over the PDF's white paper.
    return [0, 1, 2]
      .map((index) => {
        const channel = pixels[index] ?? 0;
        return Math.round(channel * alpha + 255 * (1 - alpha))
          .toString(16)
          .padStart(2, "0");
      })
      .reduce((hex, part) => hex + part, "#");
  } catch {
    // Unrendered, unavailable or security-restricted canvas: never save a mark.
    return null;
  }
}
