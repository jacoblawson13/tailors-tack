import { useEffect, useRef, useState } from "react";

import type { Clip } from "../api/client";
import type { Size } from "../lib/boardLayout";
import { paintClipAnnotations } from "../lib/clipAnnotations";
import type { PdfPage } from "../lib/pdf";
import { useInView } from "../lib/useInView";

// Draw a clip once it is within one screen of being visible.
const NEAR_SCREEN = "100% 0px";

/** The PDF crop with its saved drawing snapshot, also used by the sidebar and drag preview. */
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
    let active = true;
    let task: ReturnType<PdfPage["render"]> | undefined;
    // The PDF and saved annotations share one canvas. Paint the ink only after
    // the PDF finishes, so a late page render cannot erase the annotations.
    void Promise.resolve()
      .then(() => {
        if (!active) return;
        task = page.render(canvas, drawnWidth, { x, y, width, height });
        return task.promise;
      })
      .then(() => {
        if (!active || !task) return;
        paintClipAnnotations(canvas, clip);
        setRenderFailed(false);
      })
      .catch(() => {
        if (active) setRenderFailed(true);
      });
    return () => {
      active = false;
      task?.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page, clip, drawnWidth, x, y, width, height]);

  return (
    <span className="relative block" style={{ width: size.width, height: size.height }}>
      <canvas
        ref={canvasRef}
        width={0}
        height={0}
        aria-hidden="true"
        className="block h-full w-full rounded-sm"
      />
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
