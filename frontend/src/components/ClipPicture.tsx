import { useEffect, useRef, useState } from "react";

import type { Clip } from "../api/client";
import type { Size } from "../lib/boardLayout";
import type { PdfPage } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { ClipDrawings } from "./ClipDrawings";

// Draw a clip once it is within one screen of being visible.
const NEAR_SCREEN = "100% 0px";

/**
 * The clipped area, drawn from the PDF each time with her drawings on top: only the
 * box is stored.
 */
export function ClipPicture({
  clip,
  page,
  pageFailed,
  size,
}: {
  clip: Clip;
  page: PdfPage | null;
  pageFailed: boolean;
  size: Size;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const near = useInView(canvasRef, NEAR_SCREEN);
  const [renderFailed, setRenderFailed] = useState(false);

  const { x, y, width, height } = clip;
  const drawnWidth = size.width;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!near || !page || !canvas) return;
    const task = page.render(canvas, drawnWidth, { x, y, width, height });
    task.promise.catch(() => {
      setRenderFailed(true);
    });
    return () => {
      task.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page, drawnWidth, x, y, width, height]);

  return (
    <span className="relative block" style={{ width: size.width, height: size.height }}>
      <canvas
        ref={canvasRef}
        width={0}
        height={0}
        aria-hidden="true"
        className="block h-full w-full rounded-sm"
      />
      <ClipDrawings clip={clip} shape={page} />
      {(pageFailed || renderFailed) && (
        <span
          role="alert"
          className="absolute inset-x-2 top-2 block rounded-md bg-white p-2 text-sm shadow"
        >
          This clip couldn’t be shown.
        </span>
      )}
    </span>
  );
}
