import { useEffect, useRef, useState } from "react";

import type { Clip } from "../api/client";
import { usePatternFile } from "../api/queries";
import { paintClipAnnotations } from "../lib/clipAnnotations";
import type { PdfLoad, RenderTask } from "../lib/pdf";
import { useInView } from "../lib/useInView";

/** Load and draw only nearby snippets; never turn a library into full-page PDF images. */
export function ClipThumbnail({ clip }: { clip: Clip }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useInView(canvas, "100% 0px");
  const file = usePatternFile(clip.pattern_id, near);
  const [failed, setFailed] = useState(false);
  const { page_number: page, x, y, width, height } = clip;
  useEffect(() => {
    if (!near || !file.data || !canvas.current) return;
    let active = true;
    const isCancelled = () => !active;
    let pdf: PdfLoad | undefined;
    let drawing: RenderTask | undefined;
    const target = canvas.current;
    const blob = file.data;
    void import("../lib/pdf")
      .then(async ({ openPdf }) => {
        if (isCancelled()) return;
        pdf = openPdf(blob);
        const document = await pdf.promise;
        if (isCancelled()) return;
        const source = await document.getPage(page);
        if (isCancelled()) return;
        drawing = source.render(target, 280, { x, y, width, height });
        await drawing.promise;
        if (isCancelled()) return;
        paintClipAnnotations(target, clip);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      drawing?.cancel();
      pdf?.destroy();
    };
  }, [near, file.data, clip, page, x, y, width, height]);
  return (
    <div className="mb-3 max-h-56 overflow-auto rounded border border-ink/10 bg-ink/5">
      <canvas
        ref={canvas}
        width={0}
        height={0}
        role="img"
        aria-label={`Preview of ${clip.title ?? "untitled clip"}`}
        className="max-w-full"
      />
      {(file.isError || failed) && (
        <p role="alert" className="p-2 text-sm">
          Preview unavailable. Open the source pattern to see this clip.
        </p>
      )}
    </div>
  );
}
