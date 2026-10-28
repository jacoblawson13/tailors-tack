import { act, render, screen, waitFor } from "@testing-library/react";

import { usePatternFile } from "../api/queries";
import { paintClipAnnotations } from "../lib/clipAnnotations";
import { openPdf, type PdfDocument, type PdfPage, type RenderTask } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { seedClip } from "../test/handlers";
import { ClipThumbnail } from "./ClipThumbnail";

vi.mock("../api/queries", () => ({ usePatternFile: vi.fn() }));
vi.mock("../lib/useInView", () => ({ useInView: vi.fn() }));
vi.mock("../lib/pdf", () => ({ openPdf: vi.fn() }));
vi.mock("../lib/clipAnnotations", () => ({ paintClipAnnotations: vi.fn() }));

function deferred<T>() {
  let resolvePromise: ((value: T) => void) | undefined;
  let rejectPromise: ((error: Error) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve(value: T) {
      if (!resolvePromise) throw new Error("Promise was not initialized");
      resolvePromise(value);
    },
    reject(error: Error) {
      if (!rejectPromise) throw new Error("Promise was not initialized");
      rejectPromise(error);
    },
  };
}

const blob = new Blob(["PDF preview"], { type: "application/pdf" });
const cancelDrawing = vi.fn();
const destroyPdf = vi.fn();
const drawing: RenderTask = { promise: Promise.resolve(), cancel: cancelDrawing };
const renderPage = vi.fn<PdfPage["render"]>(() => drawing);
const page: PdfPage = { width: 612, height: 792, render: renderPage };
const getPage = vi.fn<PdfDocument["getPage"]>(() => Promise.resolve(page));
const pdfDoc: PdfDocument = { pageCount: 3, getPage };

beforeEach(() => {
  vi.clearAllMocks();
  renderPage.mockImplementation(() => drawing);
  getPage.mockImplementation(() => Promise.resolve(page));
  vi.mocked(useInView).mockReturnValue(true);
  vi.mocked(usePatternFile).mockReturnValue({
    data: blob,
    isError: false,
  } as ReturnType<typeof usePatternFile>);
  vi.mocked(openPdf).mockReturnValue({
    promise: Promise.resolve(pdfDoc),
    destroy: destroyPdf,
  });
});

describe("Clip preview loading and cleanup", () => {
  it("draws the specified region of the clip's PDF page", async () => {
    const clip = seedClip(42, {
      title: "Sleeve shaping",
      page_number: 2,
      x: 0.15,
      y: 0.3,
      width: 0.4,
      height: 0.2,
    });
    render(<ClipThumbnail clip={clip} />);

    const canvas = screen.getByRole("img", { name: "Preview of Sleeve shaping" });
    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledWith(canvas, 280, {
        x: 0.15,
        y: 0.3,
        width: 0.4,
        height: 0.2,
      });
    });
    expect(usePatternFile).toHaveBeenCalledWith(42, true);
    expect(getPage).toHaveBeenCalledWith(2);
    expect(openPdf).toHaveBeenCalledWith(blob);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("labels an untitled clip without inventing a title", async () => {
    render(<ClipThumbnail clip={seedClip(42)} />);

    expect(screen.getByRole("img", { name: "Preview of untitled clip" })).toBeVisible();
    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledOnce();
    });
  });

  it("does not request or open a PDF for a clip outside the viewing area", () => {
    vi.mocked(useInView).mockReturnValue(false);
    render(<ClipThumbnail clip={seedClip(42)} />);

    expect(usePatternFile).toHaveBeenCalledWith(42, false);
    expect(openPdf).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not open a PDF until its file is available", () => {
    vi.mocked(usePatternFile).mockReturnValue({
      data: undefined,
      isError: false,
    } as ReturnType<typeof usePatternFile>);
    render(<ClipThumbnail clip={seedClip(42)} />);

    expect(openPdf).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("explains when the file request fails without attempting PDF rendering", () => {
    vi.mocked(usePatternFile).mockReturnValue({
      data: undefined,
      isError: true,
    } as ReturnType<typeof usePatternFile>);
    render(<ClipThumbnail clip={seedClip(42)} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Preview unavailable. Open the source pattern to see this clip.",
    );
    expect(openPdf).not.toHaveBeenCalled();
  });

  it("reports a corrupt PDF instead of leaving a blank, unexplained preview", async () => {
    const pending = deferred<PdfDocument>();
    vi.mocked(openPdf).mockReturnValue({ promise: pending.promise, destroy: destroyPdf });
    render(<ClipThumbnail clip={seedClip(42)} />);
    await waitFor(() => {
      expect(openPdf).toHaveBeenCalledOnce();
    });
    await act(async () => {
      pending.reject(new Error("Invalid PDF"));
      await pending.promise.catch(() => undefined);
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Preview unavailable");
    expect(getPage).not.toHaveBeenCalled();
  });

  it("reports a PDF page that cannot be loaded", async () => {
    getPage.mockRejectedValueOnce(new Error("Page unavailable"));
    render(<ClipThumbnail clip={seedClip(42, { page_number: 3 })} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Preview unavailable");
    expect(getPage).toHaveBeenCalledWith(3);
    expect(renderPage).not.toHaveBeenCalled();
  });

  it("reports a synchronous canvas rendering failure", async () => {
    renderPage.mockImplementationOnce(() => {
      throw new Error("Canvas unavailable");
    });
    render(<ClipThumbnail clip={seedClip(42)} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Preview unavailable");
  });

  it("reports a PDF render task that rejects after rendering starts", async () => {
    const pending = deferred<undefined>();
    renderPage.mockReturnValueOnce({ promise: pending.promise, cancel: cancelDrawing });
    render(<ClipThumbnail clip={seedClip(42)} />);
    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledOnce();
    });
    await act(async () => {
      pending.reject(new Error("Drawing failed"));
      await pending.promise.catch(() => undefined);
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Preview unavailable");
  });

  it("stops loading pages if the user leaves before the document opens", async () => {
    const pending = deferred<PdfDocument>();
    vi.mocked(openPdf).mockReturnValue({ promise: pending.promise, destroy: destroyPdf });
    const view = render(<ClipThumbnail clip={seedClip(42)} />);

    await waitFor(() => {
      expect(openPdf).toHaveBeenCalledOnce();
    });
    view.unmount();
    expect(destroyPdf).toHaveBeenCalledOnce();

    await act(async () => {
      pending.resolve(pdfDoc);
      await pending.promise;
    });
    expect(getPage).not.toHaveBeenCalled();
    expect(renderPage).not.toHaveBeenCalled();
  });

  it("stops rendering and releases the PDF if the user leaves mid-render", async () => {
    const pending = deferred<undefined>();
    renderPage.mockReturnValueOnce({ promise: pending.promise, cancel: cancelDrawing });
    const view = render(<ClipThumbnail clip={seedClip(42)} />);

    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledOnce();
    });
    view.unmount();
    expect(cancelDrawing).toHaveBeenCalledOnce();
    expect(destroyPdf).toHaveBeenCalledOnce();

    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
  });

  it("does not render if the user leaves during the requested page load", async () => {
    const pending = deferred<PdfPage>();
    getPage.mockReturnValueOnce(pending.promise);
    const view = render(<ClipThumbnail clip={seedClip(42)} />);

    await waitFor(() => {
      expect(getPage).toHaveBeenCalledOnce();
    });
    view.unmount();
    await act(async () => {
      pending.resolve(page);
      await pending.promise;
    });

    expect(renderPage).not.toHaveBeenCalled();
    expect(destroyPdf).toHaveBeenCalledOnce();
  });

  it("ignores an earlier failed preview when switching to another page", async () => {
    const earlier = deferred<PdfDocument>();
    vi.mocked(openPdf)
      .mockReturnValueOnce({ promise: earlier.promise, destroy: destroyPdf })
      .mockReturnValueOnce({ promise: Promise.resolve(pdfDoc), destroy: destroyPdf });
    const first = seedClip(42, { title: "First page", page_number: 1 });
    const view = render(<ClipThumbnail clip={first} />);
    await waitFor(() => {
      expect(openPdf).toHaveBeenCalledTimes(1);
    });

    view.rerender(<ClipThumbnail clip={{ ...first, title: "Second page", page_number: 2 }} />);
    await waitFor(() => {
      expect(getPage).toHaveBeenCalledWith(2);
      expect(renderPage).toHaveBeenCalledOnce();
    });

    await act(async () => {
      earlier.reject(new Error("The previous preview failed"));
      await earlier.promise.catch(() => undefined);
    });

    expect(screen.getByRole("img", { name: "Preview of Second page" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("annotated clip previews", () => {
  it("paints saved markings only after the underlying PDF finishes rendering", async () => {
    const pending = deferred<undefined>();
    renderPage.mockReturnValue({ promise: pending.promise, cancel: cancelDrawing });
    const clip = seedClip(42, {
      annotation_strokes: [{ points: [[0.2, 0.3]], color: "#c01234", width: 0.004 }],
    });
    render(<ClipThumbnail clip={clip} />);
    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledOnce();
    });
    expect(paintClipAnnotations).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
    await waitFor(() => {
      expect(paintClipAnnotations).toHaveBeenCalledWith(
        screen.getByRole("img", { name: "Preview of untitled clip" }),
        clip,
      );
    });
  });

  it("does not paint annotations after the preview is unmounted", async () => {
    const pending = deferred<undefined>();
    renderPage.mockReturnValue({ promise: pending.promise, cancel: cancelDrawing });
    const clip = seedClip(42, {
      annotation_strokes: [{ points: [[0.2, 0.3]], color: "#c01234", width: 0.004 }],
    });
    const view = render(<ClipThumbnail clip={clip} />);
    await waitFor(() => {
      expect(renderPage).toHaveBeenCalledOnce();
    });
    view.unmount();
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
    expect(paintClipAnnotations).not.toHaveBeenCalled();
  });
});

describe("annotated preview failures", () => {
  it("reports a drawing-overlay failure instead of showing a PDF without its saved ink", async () => {
    vi.mocked(paintClipAnnotations).mockImplementationOnce(() => {
      throw new Error("Canvas context missing");
    });
    render(
      <ClipThumbnail
        clip={seedClip(42, {
          annotation_strokes: [{ points: [[0.2, 0.3]], color: "#c01234", width: 0.004 }],
        })}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Preview unavailable");
  });
});
