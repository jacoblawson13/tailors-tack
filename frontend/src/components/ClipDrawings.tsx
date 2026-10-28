import type { Clip } from "../api/client";
import type { Point } from "../lib/strokes";
import { Line } from "./MarkupLayer";

/**
 * Her drawings over a clip: the copy of the lines that crossed the clip's box when
 * she made it, cut to that box. It is a snapshot, so drawing or erasing on the page
 * later does not change the clip (see DECISIONS.md).
 */
export function ClipDrawings({
  clip,
  shape,
}: {
  clip: Clip;
  /** The page's own size in PDF units, or null until the page has loaded. */
  shape: { width: number; height: number } | null;
}) {
  const lines = clip.strokes_snapshot;
  if (!shape || lines.length === 0) return null;
  const { x, y, width, height } = clip;
  return (
    <svg
      role="img"
      aria-label={`Drawings in this clip: ${String(lines.length)} ${
        lines.length === 1 ? "line" : "lines"
      }`}
      // Only the clip's box of the page is in view; the rest of each line is cut off.
      viewBox={`${String(x * shape.width)} ${String(y * shape.height)} ${String(
        width * shape.width,
      )} ${String(height * shape.height)}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
    >
      {lines.map((line, index) => (
        <Line
          // The copy has no ids; its order is fixed for good, so the index is stable.
          key={index}
          points={line.points as Point[]}
          color={line.color}
          width={line.width}
          shape={shape}
        />
      ))}
    </svg>
  );
}
