/**
 * Stand-in for src/lib/pdf.ts in tests. jsdom has no canvas, so real PDF.js
 * cannot draw there; the Playwright smoke test covers real drawing. Tests
 * replace the module with:
 *
 *   vi.mock("../lib/pdf", () => import("../test/fakePdf"));
 *
 * and set `fakePdf` to describe the document they want.
 */
import type { PdfDocument, PdfLoad, PdfPage } from "../lib/pdf";

export const fakePdf = {
  pageCount: 3,
  /** Make opening fail, as a damaged or password-protected PDF would. */
  failToOpen: false,
  /** Pages that fail to load. */
  brokenPages: new Set<number>(),
  /** How many times a document was opened, to prove "Try again" really tries again. */
  opened: 0,
};

export function resetFakePdf(): void {
  fakePdf.pageCount = 3;
  fakePdf.failToOpen = false;
  fakePdf.brokenPages = new Set();
  fakePdf.opened = 0;
}

const letterPage: PdfPage = {
  width: 612,
  height: 792,
  render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
};

export function openPdf(file: Blob): PdfLoad {
  fakePdf.opened++;
  const { pageCount, failToOpen, brokenPages } = fakePdf;
  const promise = file.arrayBuffer().then((): PdfDocument => {
    if (failToOpen) throw new Error("Invalid PDF structure.");
    return {
      pageCount,
      getPage: (pageNumber) =>
        brokenPages.has(pageNumber)
          ? Promise.reject(new Error("Bad page."))
          : Promise.resolve(letterPage),
    };
  });
  return { promise, destroy: () => undefined };
}
