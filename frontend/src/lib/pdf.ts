/**
 * The only module that talks to PDF.js. Pages depend on the small interfaces
 * below, not on PDF.js itself, so tests can swap in a fake document: jsdom has
 * no canvas and cannot draw a PDF.
 *
 * We use PDF.js's "legacy" build. The standard build relies on JavaScript features
 * so new that current Chrome lacks them (Map.getOrInsertComputed), let alone the
 * Safari on an iPad that is a few versions behind. The legacy build adds them.
 */
import {
  getDocument,
  GlobalWorkerOptions,
  RenderingCancelledException,
  type PDFDocumentLoadingTask,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// PDF.js parses the file in a Web Worker so a large pattern never freezes the page.
GlobalWorkerOptions.workerSrc = workerUrl;

// Font, character-map and image-decoder files PDF.js loads on demand. vite.config.ts
// serves them in development and copies them into the build.
const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`;

// Safari refuses to draw canvases larger than about 16.7 million pixels.
const MAX_CANVAS_PIXELS = 16_000_000;

export interface RenderTask {
  /** Resolves when drawn, or when cancelled. Rejects only if drawing failed. */
  promise: Promise<void>;
  cancel(): void;
}

/** Part of a page, in fractions of its width and height, from the top-left corner. */
export interface PdfRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WHOLE_PAGE: PdfRegion = { x: 0, y: 0, width: 1, height: 1 };

export interface PdfPage {
  /** Size in PDF points (1/72 inch) at zoom 1, after the PDF's own page rotation. */
  readonly width: number;
  readonly height: number;
  /**
   * Draw the page, or just `region` of it, into the canvas so the drawing is
   * `cssWidth` CSS pixels wide.
   */
  render(canvas: HTMLCanvasElement, cssWidth: number, region?: PdfRegion): RenderTask;
}

export interface PdfDocument {
  readonly pageCount: number;
  /** Pages are numbered from 1, as printed in a PDF reader. */
  getPage(pageNumber: number): Promise<PdfPage>;
}

export interface PdfLoad {
  promise: Promise<PdfDocument>;
  /** Stop loading, or free a loaded document. Always call it when done. */
  destroy(): void;
}

export function openPdf(file: Blob): PdfLoad {
  let task: PDFDocumentLoadingTask | undefined;
  let destroyed = false;

  const promise = file.arrayBuffer().then(async (buffer) => {
    if (destroyed) throw new Error("PDF loading was cancelled.");
    task = getDocument({
      data: new Uint8Array(buffer),
      cMapUrl: `${ASSETS}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${ASSETS}standard_fonts/`,
      wasmUrl: `${ASSETS}wasm/`,
      iccUrl: `${ASSETS}iccs/`,
      // Our Content-Security-Policy does not allow WebAssembly. Saying so up front makes
      // PDF.js use its plain JavaScript decoders instead of failing first.
      useWasm: false,
    });
    const doc = await task.promise;
    return {
      pageCount: doc.numPages,
      getPage: async (pageNumber: number) => wrapPage(await doc.getPage(pageNumber)),
    };
  });

  return {
    promise,
    destroy: () => {
      destroyed = true;
      void task?.destroy();
    },
  };
}

function wrapPage(page: PDFPageProxy): PdfPage {
  const natural = page.getViewport({ scale: 1 });
  return {
    width: natural.width,
    height: natural.height,
    render(canvas, cssWidth, region = WHOLE_PAGE) {
      const regionWidth = natural.width * region.width;
      const regionHeight = natural.height * region.height;
      const scale = cssWidth / regionWidth;
      // Draw at the screen's real pixel density (2x on an iPad) so text stays sharp,
      // but never past Safari's canvas size limit.
      const density = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MAX_CANVAS_PIXELS / (regionWidth * scale * regionHeight * scale)),
      );
      const total = scale * density;
      // Shift the page so the region's top-left corner lands at the canvas's;
      // whatever falls outside the canvas is simply not drawn.
      const viewport = page.getViewport({
        scale: total,
        offsetX: -natural.width * region.x * total,
        offsetY: -natural.height * region.y * total,
      });
      canvas.width = Math.floor(regionWidth * total);
      canvas.height = Math.floor(regionHeight * total);
      let task: ReturnType<PDFPageProxy["render"]>;
      try {
        task = page.render({ canvas, viewport });
      } catch (error) {
        // A failure here must not crash the page; report it like a failed drawing.
        return {
          promise: Promise.reject(error instanceof Error ? error : new Error(String(error))),
          cancel: () => undefined,
        };
      }
      return {
        promise: task.promise.catch((error: unknown) => {
          if (error instanceof RenderingCancelledException) return;
          throw error;
        }),
        cancel: () => {
          task.cancel();
        },
      };
    },
  };
}
