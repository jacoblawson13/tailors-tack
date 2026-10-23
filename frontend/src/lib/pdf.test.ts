import { openPdf } from "./pdf";

// jsdom has no canvas renderer. Replace only PDF.js at the module boundary;
// every assertion below runs the real application wrapper in pdf.ts.
const pdfjs = vi.hoisted(() => {
  class CancelledRender extends Error {}
  return {
    getDocument: vi.fn((): unknown => undefined),
    workerOptions: { workerSrc: "" },
    CancelledRender,
  };
});

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: pdfjs.getDocument,
  GlobalWorkerOptions: pdfjs.workerOptions,
  RenderingCancelledException: pdfjs.CancelledRender,
}));

function samplePdf(): Blob {
  return new Blob(["%PDF-1.4\n"], { type: "application/pdf" });
}

function fakePage(width = 612, height = 792) {
  const renderTask = { promise: Promise.resolve(), cancel: vi.fn() };
  const getViewport = vi.fn((options: { scale: number; offsetX?: number; offsetY?: number }) => ({
    width: width * options.scale,
    height: height * options.scale,
  }));
  const render = vi.fn(() => renderTask);
  return { getViewport, render, renderTask };
}

function prepareDocument(page = fakePage()) {
  const getPage = vi.fn(() => Promise.resolve(page));
  const doc = { numPages: 3, getPage };
  const destroy = vi.fn(() => Promise.resolve());
  pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve(doc), destroy });
  return { getPage, destroy, page };
}

beforeEach(() => {
  pdfjs.getDocument.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PDF loading and cleanup", () => {
  it("passes the file bytes and local PDF resources to PDF.js with WebAssembly disabled", async () => {
    prepareDocument();

    const loaded = await openPdf(samplePdf()).promise;

    expect(loaded.pageCount).toBe(3);
    expect(pdfjs.getDocument).toHaveBeenCalledWith({
      data: new Uint8Array(new TextEncoder().encode("%PDF-1.4\n")),
      cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
      wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`,
      iccUrl: `${import.meta.env.BASE_URL}pdfjs/iccs/`,
      useWasm: false,
    });
  });

  it("cancels loading before the blob finishes reading without opening PDF.js", async () => {
    let resolveRead: (buffer: ArrayBuffer) => void = () => {
      throw new Error("The read was not started.");
    };
    const file = {
      arrayBuffer: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveRead = resolve;
        }),
    } as Blob;

    const loading = openPdf(file);
    loading.destroy();
    resolveRead(new ArrayBuffer(1));

    await expect(loading.promise).rejects.toThrow("PDF loading was cancelled.");
    expect(pdfjs.getDocument).not.toHaveBeenCalled();
  });

  it("forwards cleanup to the PDF.js loading task after the document was opened", async () => {
    const { destroy } = prepareDocument();
    const loading = openPdf(samplePdf());
    await loading.promise;

    loading.destroy();

    expect(destroy).toHaveBeenCalledOnce();
  });

  it("propagates errors reading the original file", async () => {
    const brokenFile = {
      arrayBuffer: () => Promise.reject(new Error("File is no longer readable.")),
    } as Blob;

    await expect(openPdf(brokenFile).promise).rejects.toThrow("File is no longer readable.");
    expect(pdfjs.getDocument).not.toHaveBeenCalled();
  });

  it("propagates a synchronous PDF.js startup failure", async () => {
    pdfjs.getDocument.mockImplementation(() => {
      throw new Error("PDF worker cannot start.");
    });

    await expect(openPdf(samplePdf()).promise).rejects.toThrow("PDF worker cannot start.");
  });

  it("propagates a damaged-document rejection from PDF.js", async () => {
    pdfjs.getDocument.mockReturnValue({
      promise: Promise.reject(new Error("Invalid PDF structure.")),
      destroy: vi.fn(),
    });

    await expect(openPdf(samplePdf()).promise).rejects.toThrow("Invalid PDF structure.");
  });

  it("requests one-based page numbers and exposes their natural dimensions", async () => {
    const { getPage } = prepareDocument(fakePage(420, 595));
    const doc = await openPdf(samplePdf()).promise;

    const page = await doc.getPage(2);

    expect(getPage).toHaveBeenCalledWith(2);
    expect(page.width).toBe(420);
    expect(page.height).toBe(595);
  });

  it("preserves failures when requesting an invalid or unreadable PDF page", async () => {
    const { getPage } = prepareDocument();
    getPage.mockRejectedValueOnce(new Error("Page 4 is unavailable."));
    const doc = await openPdf(samplePdf()).promise;

    await expect(doc.getPage(4)).rejects.toThrow("Page 4 is unavailable.");
  });
});

describe("PDF page rendering", () => {
  it("renders a whole page at device pixel density and sets canvas dimensions", async () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const { page } = prepareDocument();
    const doc = await openPdf(samplePdf()).promise;
    const canvas = document.createElement("canvas");
    const pdfPage = await doc.getPage(1);

    await expect(pdfPage.render(canvas, 612).promise).resolves.toBeUndefined();

    expect(page.getViewport).toHaveBeenNthCalledWith(1, { scale: 1 });
    expect(page.getViewport).toHaveBeenNthCalledWith(2, {
      scale: 2,
      offsetX: -0,
      offsetY: -0,
    });
    expect(canvas.width).toBe(1224);
    expect(canvas.height).toBe(1584);
    expect(page.render).toHaveBeenCalledWith({
      canvas,
      viewport: { width: 1224, height: 1584 },
    });
  });

  it("renders a clipped region using scaled offsets and region-sized canvas dimensions", async () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const { page } = prepareDocument();
    const doc = await openPdf(samplePdf()).promise;
    const canvas = document.createElement("canvas");
    const pdfPage = await doc.getPage(1);

    await pdfPage.render(canvas, 306, { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }).promise;

    expect(page.getViewport).toHaveBeenNthCalledWith(2, {
      scale: 2,
      offsetX: -306,
      offsetY: -792,
    });
    expect(canvas.width).toBe(612);
    expect(canvas.height).toBe(396);
  });

  it("caps large canvases even on high-density screens", async () => {
    vi.stubGlobal("devicePixelRatio", 3);
    const { page } = prepareDocument(fakePage(5000, 5000));
    const doc = await openPdf(samplePdf()).promise;
    const canvas = document.createElement("canvas");
    const pdfPage = await doc.getPage(1);

    await pdfPage.render(canvas, 5000).promise;

    expect(canvas.width).toBe(4000);
    expect(canvas.height).toBe(4000);
    expect(page.getViewport).toHaveBeenNthCalledWith(2, {
      scale: 0.8,
      offsetX: -0,
      offsetY: -0,
    });
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_000_000);
  });

  it("uses density 1 when the browser reports an invalid pixel ratio", async () => {
    vi.stubGlobal("devicePixelRatio", 0);
    const { page } = prepareDocument();
    const doc = await openPdf(samplePdf()).promise;
    const canvas = document.createElement("canvas");
    const pdfPage = await doc.getPage(1);

    await pdfPage.render(canvas, 612).promise;

    expect(canvas.width).toBe(612);
    expect(canvas.height).toBe(792);
    expect(page.getViewport).toHaveBeenNthCalledWith(2, {
      scale: 1,
      offsetX: -0,
      offsetY: -0,
    });
  });

  it("treats a cancelled PDF.js render as an ordinary cancellation", async () => {
    const { page } = prepareDocument();
    page.render.mockReturnValue({
      promise: Promise.reject(new pdfjs.CancelledRender("Render cancelled.")),
      cancel: vi.fn(),
    });
    const doc = await openPdf(samplePdf()).promise;
    const pdfPage = await doc.getPage(1);

    await expect(
      pdfPage.render(document.createElement("canvas"), 612).promise,
    ).resolves.toBeUndefined();
  });

  it("propagates other asynchronous drawing failures instead of swallowing them", async () => {
    const { page } = prepareDocument();
    page.render.mockReturnValue({
      promise: Promise.reject(new Error("Canvas allocation failed.")),
      cancel: vi.fn(),
    });
    const doc = await openPdf(samplePdf()).promise;
    const pdfPage = await doc.getPage(1);

    await expect(pdfPage.render(document.createElement("canvas"), 612).promise).rejects.toThrow(
      "Canvas allocation failed.",
    );
  });

  it("turns a synchronous PDF.js drawing exception into a rejected render promise", async () => {
    const { page } = prepareDocument();
    page.render.mockImplementation(() => {
      throw new Error("Rendering failed before starting.");
    });
    const doc = await openPdf(samplePdf()).promise;
    const pdfPage = await doc.getPage(1);
    const rendered = pdfPage.render(document.createElement("canvas"), 612);

    await expect(rendered.promise).rejects.toThrow("Rendering failed before starting.");
    expect(() => {
      rendered.cancel();
    }).not.toThrow();
  });

  it("forwards cancellation to the active PDF.js rendering task", async () => {
    const { page } = prepareDocument();
    const doc = await openPdf(samplePdf()).promise;
    const pdfPage = await doc.getPage(1);
    const rendered = pdfPage.render(document.createElement("canvas"), 612);

    rendered.cancel();

    expect(page.renderTask.cancel).toHaveBeenCalledOnce();
  });
});
