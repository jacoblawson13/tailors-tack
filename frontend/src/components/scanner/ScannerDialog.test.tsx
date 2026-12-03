import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../api/client";
import { createDetector } from "../../lib/scanner/detect";
import { wholeImage, type Quad } from "../../lib/scanner/geometry";
import {
  copyImage,
  encodePage,
  imageDataUrl,
  readPhoto,
  renderPage,
} from "../../lib/scanner/image";
import { scanPdf } from "../../lib/scanner/pdf";
import ScannerDialog from "./ScannerDialog";
import type { Draft } from "./PageEditor";

vi.mock("../../lib/scanner/detect", () => ({ createDetector: vi.fn() }));
vi.mock("../../lib/scanner/image", () => ({
  copyImage: vi.fn(),
  encodePage: vi.fn(),
  imageDataUrl: vi.fn(),
  readPhoto: vi.fn(),
  renderPage: vi.fn(),
}));
vi.mock("../../lib/scanner/pdf", () => ({ scanPdf: vi.fn() }));

function photoCanvas() {
  const result = document.createElement("canvas");
  result.width = 200;
  result.height = 100;
  return result;
}

vi.mock("./Camera", () => ({
  Camera: ({
    onCapture,
    onPhoto,
    automatic,
    onAutomaticChange,
  }: {
    onCapture: (source: HTMLCanvasElement, corners: Quad | null) => void;
    onPhoto: (file: File) => Promise<void>;
    automatic: boolean;
    onAutomaticChange: (value: boolean) => void;
  }) => (
    <div>
      <button
        type="button"
        onClick={() => {
          onCapture(photoCanvas(), wholeImage);
        }}
      >
        Capture detected page
      </button>
      <button
        type="button"
        onClick={() => {
          onCapture(photoCanvas(), null);
        }}
      >
        Capture without edges
      </button>
      <button
        type="button"
        onClick={() => {
          void onPhoto(new File(["photo"], "photo.jpg", { type: "image/jpeg" }));
        }}
      >
        Choose example photo
      </button>
      <button
        type="button"
        onClick={() => {
          onAutomaticChange(!automatic);
        }}
      >
        {automatic ? "Disable auto capture" : "Enable auto capture"}
      </button>
    </div>
  ),
}));
vi.mock("./PageEditor", () => ({
  PageEditor: ({
    draft,
    onChange,
    onAccept,
    onRetake,
    busy,
  }: {
    draft: Draft;
    onChange: (draft: Draft) => void;
    onAccept: () => void;
    onRetake: () => void;
    busy: boolean;
  }) => (
    <div>
      <p>{draft.needsCrop ? "Manual crop required" : "Detected crop ready"}</p>
      <button
        type="button"
        onClick={() => {
          onChange({ ...draft, turn: 1, filter: "gray", enhance: true });
        }}
      >
        Edit scan settings
      </button>
      <button type="button" disabled={busy} onClick={onAccept}>
        Keep test page
      </button>
      <button type="button" disabled={busy} onClick={onRetake}>
        Retake test page
      </button>
    </div>
  ),
}));

const onClose = vi.fn();
const onFinish = vi.fn<(file: File, title: string) => Promise<void>>();
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");

async function keepExample(
  user: ReturnType<typeof userEvent.setup>,
  labeled = "Capture detected page",
) {
  await user.click(screen.getByRole("button", { name: labeled }));
  await user.click(screen.getByRole("button", { name: "Keep test page" }));
  expect(await screen.findByRole("heading", { name: /Document preview/ })).toBeVisible();
}

describe("scanner document workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true;
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
      },
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,AA==",
    );
    vi.mocked(createDetector).mockImplementation(() => vi.fn(() => null));
    vi.mocked(copyImage).mockImplementation(() => photoCanvas());
    vi.mocked(renderPage).mockImplementation(() => photoCanvas());
    vi.mocked(encodePage).mockImplementation(() =>
      Promise.resolve({
        jpeg: new Blob(["page"], { type: "image/jpeg" }),
        width: 200,
        height: 100,
      }),
    );
    vi.mocked(imageDataUrl).mockResolvedValue("data:image/jpeg;base64,AA==");
    vi.mocked(readPhoto).mockResolvedValue(photoCanvas());
    vi.mocked(scanPdf).mockImplementation(
      (_pages, title) => new File(["%PDF-1.4\n"], `${title}.pdf`, { type: "application/pdf" }),
    );
    onFinish.mockResolvedValue(undefined);
  });

  afterEach(() => {
    // Unmount React while the native dialog method shims still exist.
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalShowModal)
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, "close", originalClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });

  it("opens a modal and closes without uploading or losing work", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Existing title" onClose={onClose} onFinish={onFinish} />);
    expect(screen.getByRole("heading", { name: "Scan Document" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Capture detected page" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close scanner" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it("retains manual crop fallback when edge detection is uncertain", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Capture without edges" }));
    expect(screen.getByText("Manual crop required")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Edit scan settings" }));
    await keepEditor(user);
    expect(renderPage).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      wholeImage,
      1,
      "gray",
      true,
    );
  });

  it("survives an edge detector exception and still allows manual crop", async () => {
    vi.mocked(createDetector).mockImplementation(() => () => {
      throw new Error("edge detector failed");
    });
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Capture without edges" }));
    expect(screen.getByText("Manual crop required")).toBeVisible();
  });

  it("captures, prepares, and saves the selected document name with exactly one page", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="  Sewing notes  " onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    expect(screen.getByRole("button", { name: "Preview page 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    await waitFor(() => {
      expect(onFinish).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Sewing notes.pdf", type: "application/pdf" }),
        "Sewing notes",
      );
    });
    expect(scanPdf).toHaveBeenCalledWith(
      [expect.objectContaining({ width: 200, height: 100, id: 1 })],
      "Sewing notes",
    );
  });

  it("allows multiple pages to be added and reordered before saving", async () => {
    let current = 0;
    vi.mocked(encodePage).mockImplementation(() =>
      Promise.resolve({
        jpeg: new Blob([`photo ${String(++current)}`]),
        width: 200,
        height: 100,
      }),
    );
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Two pages" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add page" }));
    await keepExample(user);
    expect(screen.getByRole("button", { name: "Preview page 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Move page 2 earlier" }));
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    await waitFor(() => {
      expect(scanPdf).toHaveBeenCalledOnce();
    });
    const output = vi.mocked(scanPdf).mock.calls[0]?.[0];
    expect(output).toHaveLength(2);
    expect(await output?.[0]?.jpeg.text()).toBe("photo 2");
    expect(await output?.[1]?.jpeg.text()).toBe("photo 1");
  });

  it("can select and delete a page, then return to scanning without retaining deleted pages", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Second draft" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add page" }));
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Preview page 1" }));
    expect(screen.getByRole("button", { name: "Preview page 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Delete page 1" }));
    expect(screen.getAllByRole("button", { name: /Preview page/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Preview page 1" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add page" }));
    expect(screen.getByRole("button", { name: "Review pages (1)" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Review pages (1)" }));
    expect(screen.getByRole("heading", { name: "Document preview (1 page)" })).toBeVisible();
  });

  it("retakes an unsatisfactory photograph without adding it", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Retake" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Capture detected page" }));
    await user.click(screen.getByRole("button", { name: "Retake test page" }));
    expect(screen.getByRole("button", { name: "Capture detected page" })).toBeVisible();
    expect(encodePage).not.toHaveBeenCalled();
  });

  it("reports photo decoding errors but leaves the camera stage open for recovery", async () => {
    vi.mocked(readPhoto).mockRejectedValue(new Error("bad format"));
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Choose example photo" }));
    expect(await screen.findByText(/Couldn’t open that photo/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Capture detected page" })).toBeVisible();
  });

  it("accepts photos decoded via Safari's image fallback", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Choose example photo" }));
    expect(await screen.findByText("Manual crop required")).toBeVisible();
    expect(readPhoto).toHaveBeenCalledOnce();
  });

  it("does not lose a draft when JPEG preparation fails", async () => {
    vi.mocked(encodePage).mockRejectedValue(new Error("JPEG failed"));
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await user.click(screen.getByRole("button", { name: "Capture detected page" }));
    await user.click(screen.getByRole("button", { name: "Keep test page" }));
    expect(await screen.findByText(/Couldn’t prepare this page/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Keep test page" })).toBeVisible();
  });

  it("rejects blank and excessively long document titles without uploading", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(screen.getByText("Enter a title.")).toBeVisible();
    expect(onFinish).not.toHaveBeenCalled();
    const input = screen.getByRole("textbox", { name: "Document name" });
    fireEvent.change(input, { target: { value: "X".repeat(201) } });
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(screen.getByText(/Title must be 200 characters or fewer/)).toBeVisible();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it("rejects invalid generated files before they reach the upload API", async () => {
    vi.mocked(scanPdf).mockReturnValue(
      new File(["not a PDF"], "not-scanned.txt", { type: "text/plain" }),
    );
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Bad format" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(await screen.findByText(/Remove some pages to save this scan/)).toBeVisible();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it("shows duplicate-title API errors next to the title field so it can be corrected", async () => {
    onFinish.mockRejectedValue(new ApiError(409, "duplicate_title", "That title already exists."));
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Sewing notes" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(await screen.findByText("That title already exists.")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Document name" })).toHaveValue("Sewing notes");
  });

  it("shows network/server upload failures while keeping all scanned pages available", async () => {
    onFinish.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Sewing notes" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(await screen.findByText(/Check your connection and try again/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Preview page 1" })).toBeVisible();
  });

  it("displays a preview fallback without deleting a scanned page if image loading fails", async () => {
    vi.mocked(imageDataUrl).mockRejectedValue(new Error("decoder failed"));
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Preview fallback" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    expect(await screen.findByText("Couldn’t display the page preview.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Preview page 1" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add to Library" })).toBeEnabled();
  });

  it("does not allow an empty PDF after the user deletes their last scanned page", async () => {
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Empty draft" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Delete page 1" }));
    expect(screen.getByRole("button", { name: "Add to Library" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Document preview (0 pages)" })).toBeVisible();
    expect(scanPdf).not.toHaveBeenCalled();
  });

  it("shows PDF assembly errors but retains the scan so the user can retry", async () => {
    vi.mocked(scanPdf).mockImplementation(() => {
      throw new Error("broken PDF");
    });
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Retry scan" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(await screen.findByText(/Check your connection and try again/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Preview page 1" })).toBeVisible();
  });

  it("supports cancelling the scanner by Escape while not saving", () => {
    render(<ScannerDialog initialTitle="" onClose={onClose} onFinish={onFinish} />);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps the dialog open and disables destructive navigation during pending upload", async () => {
    let finish: (() => void) | undefined;
    onFinish.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    render(<ScannerDialog initialTitle="Pending" onClose={onClose} onFinish={onFinish} />);
    await keepExample(user);
    await user.click(screen.getByRole("button", { name: "Add to Library" }));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "Saving your scan to the Library",
    );
    expect(screen.getByRole("button", { name: "Close scanner" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add to Library" })).toBeDisabled();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    finish?.();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Close scanner" })).toBeEnabled();
    });
  });
});

async function keepEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Keep test page" }));
  await waitFor(() => {
    expect(screen.getByRole("heading", { name: /Document preview/ })).toBeVisible();
  });
}
