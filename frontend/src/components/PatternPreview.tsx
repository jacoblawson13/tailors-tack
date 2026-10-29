import { useEffect, useRef, useState } from "react";

import { usePatternFile } from "../api/queries";
import type { PdfLoad, RenderTask } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { PatternIcon } from "./icons";

const WIDTH = 56;

/**
 * A small picture of the pattern's first page, used as its icon. It loads only
 * once the tile is near the screen, and shows the plain pattern icon until it is
 * drawn, or if the PDF cannot be drawn. Decorative: the title beside it names it.
 */
export function PatternPreview({ patternId }: { patternId: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Watch the box, not the canvas: a hidden canvas never counts as on screen.
  const near = useInView(box, "100% 0px");
  const file = usePatternFile(patternId, near);
  const [drawn, setDrawn] = useState(false);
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
        const first = await document.getPage(1);
        if (isCancelled()) return;
        drawing = first.render(target, WIDTH);
        await drawing.promise;
        if (!isCancelled()) setDrawn(true);
      })
      .catch(() => {
        // Keep the plain icon; the pattern page itself explains a damaged PDF.
      });
    return () => {
      active = false;
      drawing?.cancel();
      pdf?.destroy();
    };
  }, [near, file.data]);
  return (
    <span
      ref={box}
      className="relative flex h-18 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-line bg-white"
    >
      <canvas
        ref={canvas}
        width={0}
        height={0}
        aria-hidden="true"
        hidden={!drawn}
        className="block max-h-full max-w-full object-contain"
      />
      {!drawn && <PatternIcon className="size-10" />}
    </span>
  );
}
