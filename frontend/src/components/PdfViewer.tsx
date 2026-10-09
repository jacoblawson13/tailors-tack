import { useCallback, useEffect, useRef, useState } from "react";

import { openPdf, type PdfDocument, type PdfPage } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { Button } from "./Button";

// Draw a page once it is within one screen of being visible...
const NEAR_SCREEN = "100% 0px";
// ...and call it the current page while it crosses the middle of the screen.
const MIDDLE_LINE = "-50% 0px -50% 0px";

// Until a page has loaded we only know page 1's shape; US Letter is the guess before that.
const LETTER_ASPECT = { width: 612, height: 792 };

type Opened = { status: "opening" } | { status: "ready"; doc: PdfDocument } | { status: "failed" };

/** Shows every page of a PDF, top to bottom, drawing only the pages near the screen. */
export function PdfViewer({ file }: { file: Blob }) {
  // A new key starts a fresh attempt at opening the file.
  const [attempt, setAttempt] = useState(0);
  return (
    <OpenedPdf
      key={attempt}
      file={file}
      onRetry={() => {
        setAttempt((n) => n + 1);
      }}
    />
  );
}

function OpenedPdf({ file, onRetry }: { file: Blob; onRetry: () => void }) {
  const [opened, setOpened] = useState<Opened>({ status: "opening" });

  useEffect(() => {
    // PDF.js lives outside React, so opening and freeing the document is an effect.
    // The file itself was already fetched through TanStack Query.
    const load = openPdf(file);
    let active = true;
    load.promise.then(
      (doc) => {
        if (active) setOpened({ status: "ready", doc });
      },
      () => {
        // A load cancelled by the cleanup below is not a damaged PDF.
        if (active) setOpened({ status: "failed" });
      },
    );
    return () => {
      active = false;
      load.destroy();
    };
  }, [file]);

  if (opened.status === "opening") {
    return (
      <p role="status" className="text-muted">
        Opening the PDF…
      </p>
    );
  }
  if (opened.status === "failed") {
    return (
      <div role="alert" className="space-y-3">
        <p>
          We couldn’t open this PDF. It may be damaged or password-protected. Try opening it in
          another PDF reader to check.
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  return <PdfPages doc={opened.doc} />;
}

function PdfPages({ doc }: { doc: PdfDocument }) {
  const [aspect, setAspect] = useState(LETTER_ASPECT);
  const [current, setCurrent] = useState(1);
  // Pages crossing the middle of the screen right now. Usually one; none while the gap
  // between two pages is there, and then the current page stays what it was.
  const centered = useRef(new Set<number>());

  const onCenterChange = useCallback((pageNumber: number, isCentered: boolean) => {
    if (isCentered) centered.current.add(pageNumber);
    else centered.current.delete(pageNumber);
    if (centered.current.size > 0) setCurrent(Math.min(...centered.current));
  }, []);

  useEffect(() => {
    let cancelled = false;
    doc.getPage(1).then(
      (page) => {
        if (!cancelled) setAspect({ width: page.width, height: page.height });
      },
      () => undefined, // Page 1 will show its own error.
    );
    return () => {
      cancelled = true;
    };
  }, [doc]);

  const pageNumbers = Array.from({ length: doc.pageCount }, (_, i) => i + 1);

  return (
    <div>
      <p className="sticky top-0 z-10 border-b border-ink/10 bg-paper/95 py-2 text-sm">
        Page {current} of {doc.pageCount}
      </p>
      <div className="mt-4 space-y-4">
        {pageNumbers.map((pageNumber) => (
          <PdfPageView
            key={pageNumber}
            doc={doc}
            pageNumber={pageNumber}
            pageCount={doc.pageCount}
            placeholderAspect={aspect}
            onCenterChange={onCenterChange}
          />
        ))}
      </div>
    </div>
  );
}

interface PdfPageViewProps {
  doc: PdfDocument;
  pageNumber: number;
  pageCount: number;
  placeholderAspect: { width: number; height: number };
  onCenterChange: (pageNumber: number, isCentered: boolean) => void;
}

function PdfPageView({
  doc,
  pageNumber,
  pageCount,
  placeholderAspect,
  onCenterChange,
}: PdfPageViewProps) {
  const figureRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const near = useInView(figureRef, NEAR_SCREEN);
  const atMiddle = useInView(figureRef, MIDDLE_LINE);
  const [page, setPage] = useState<PdfPage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onCenterChange(pageNumber, atMiddle);
  }, [atMiddle, pageNumber, onCenterChange]);

  // Load the page the first time it comes near the screen.
  useEffect(() => {
    if (!near || page) return;
    let cancelled = false;
    doc.getPage(pageNumber).then(
      (loaded) => {
        if (!cancelled) setPage(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [near, page, doc, pageNumber]);

  // Draw it while it is near the screen. When it scrolls away, shrink the canvas to
  // nothing: a drawn page can take 15 MB of memory, which adds up fast on an iPad.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!near || !page || !canvas) return;
    const task = page.render(canvas, canvas.clientWidth);
    task.promise.catch(() => {
      setFailed(true);
    });
    return () => {
      task.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page]);

  const shape = page ?? placeholderAspect;
  return (
    <figure
      ref={figureRef}
      aria-label={`Page ${String(pageNumber)} of ${String(pageCount)}`}
      className="relative"
    >
      <canvas
        ref={canvasRef}
        // Start empty: a blank canvas still reserves memory at its default size.
        width={0}
        height={0}
        aria-hidden="true"
        className="block w-full rounded-sm bg-white shadow-sm ring-1 ring-ink/10"
        style={{ aspectRatio: `${String(shape.width)} / ${String(shape.height)}` }}
      />
      {failed && (
        <p role="alert" className="absolute inset-x-4 top-4 rounded-md bg-white p-3 shadow">
          Page {pageNumber} couldn’t be shown.
        </p>
      )}
    </figure>
  );
}
