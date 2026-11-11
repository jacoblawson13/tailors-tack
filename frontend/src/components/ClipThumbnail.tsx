import { useEffect, useRef, useState } from "react";

import type { Clip } from "../api/client";
import { usePatternFile } from "../api/queries";
import type { PdfLoad, RenderTask } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { ClipDrawings } from "./ClipDrawings";

/** Load and draw only nearby snippets; never turn a library into full-page PDF images. */
export function ClipThumbnail({ clip, compact = false }: { clip: Clip; compact?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useInView(canvas, "100% 0px");
  const file = usePatternFile(clip.pattern_id, near);
  const [failed, setFailed] = useState(false);
  // The page's size, once loaded, so her drawings can be laid over the snippet.
  const [shape, setShape] = useState<{ width: number; height: number } | null>(null);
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
        setShape({ width: source.width, height: source.height });
        drawing = source.render(target, 280, { x, y, width, height });
        await drawing.promise;
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      drawing?.cancel();
      pdf?.destroy();
    };
  }, [near, file.data, page, x, y, width, height]);
  return (
    <div
      className={
        compact
          ? "flex h-24 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-wash/40"
          : "mb-3 max-h-56 overflow-auto rounded border border-ink/10 bg-ink/5"
      }
    >
      <span className="relative inline-block max-w-full align-top">
        <canvas
          ref={canvas}
          width={0}
          height={0}
          role="img"
          aria-label={`Preview of ${clip.title ?? "untitled clip"}`}
          className={compact ? "block max-h-24 max-w-full" : "block max-w-full"}
        />
        <ClipDrawings clip={clip} shape={shape} />
      </span>
      {(file.isError || failed) && (
        <p role="alert" className="p-2 text-sm">
          Preview unavailable. Open the source pattern to see this clip.
        </p>
      )}
    </div>
  );
}
