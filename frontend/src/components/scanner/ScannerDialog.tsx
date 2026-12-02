import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, errorMessage } from "../../api/client";
import { createDetector } from "../../lib/scanner/detect";
import { wholeImage, type Quad } from "../../lib/scanner/geometry";
import {
  copyImage,
  encodePage,
  imageDataUrl,
  readPhoto,
  renderPage,
  type ScanPage,
} from "../../lib/scanner/image";
import { scanPdf } from "../../lib/scanner/pdf";
import { validateUploadFiles, validateTitle } from "../../lib/validation";
import { Alert } from "../Alert";
import { Button } from "../Button";
import { TextField } from "../TextField";
import { Camera } from "./Camera";
import { PageEditor, type Draft } from "./PageEditor";

interface ScannerProps {
  initialTitle: string;
  onClose: () => void;
  onFinish: (file: File, title: string) => Promise<void>;
}

interface StoredPage extends ScanPage {
  id: number;
  thumbnail: string;
}

function PageImage({ jpeg, number }: { jpeg: Blob; number: number }) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const image = ref.current;
    if (!image) return;
    let active = true;
    void imageDataUrl(jpeg).then(
      (src) => {
        if (active) image.src = src;
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [jpeg]);
  return failed ? (
    <p role="status">Couldn’t display the page preview.</p>
  ) : (
    <img
      ref={ref}
      alt={`Scanned page ${String(number)}`}
      className="mx-auto max-h-[48dvh] max-w-full object-contain shadow"
    />
  );
}

export default function ScannerDialog({ initialTitle, onClose, onFinish }: ScannerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pageId = useRef(0);
  const [stage, setStage] = useState<"camera" | "edit" | "review">("camera");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pages, setPages] = useState<StoredPage[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [automatic, setAutomatic] = useState(true);
  const [title, setTitle] = useState(initialTitle);
  const [nameError, setNameError] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const selectedIndex = pages.findIndex((page) => page.id === selectedId);
  const selected = pages[selectedIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
    };
  }, []);

  const captured = useCallback((source: HTMLCanvasElement, detected: Quad | null) => {
    let corners = detected;
    if (!corners) {
      try {
        corners = createDetector()(source, source.width, source.height);
      } catch {
        // The original image can still be adjusted with the manual handles.
      }
    }
    setError("");
    setDraft({
      source,
      corners: corners ?? wholeImage,
      turn: 0,
      filter: "color",
      enhance: false,
      needsCrop: !corners,
    });
    setStage("edit");
  }, []);

  async function choosePhoto(file: File) {
    setError("");
    setBusy(true);
    try {
      captured(await readPhoto(file), null);
    } catch {
      setError("Couldn’t open that photo. Try a JPEG, PNG, or another image Safari can open.");
    } finally {
      setBusy(false);
    }
  }

  async function keepPage() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      // Give the browser a frame to show the busy state before processing full-resolution pixels.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            resolve();
          }),
        ),
      );
      const canvas = renderPage(
        draft.source,
        draft.corners,
        draft.turn,
        draft.filter,
        draft.enhance,
      );
      const thumbnailScale = 144 / Math.max(canvas.width, canvas.height);
      const thumbnail = copyImage(
        canvas,
        canvas.width * thumbnailScale,
        canvas.height * thumbnailScale,
      ).toDataURL("image/jpeg", 0.8);
      const page = await encodePage(canvas);
      const id = ++pageId.current;
      setPages((current) => [...current, { ...page, id, thumbnail }]);
      setSelectedId(id);
      setDraft(null);
      setStage("review");
    } catch {
      setError("Couldn’t prepare this page. Try again or retake it.");
    } finally {
      setBusy(false);
    }
  }

  function movePage(index: number, offset: number) {
    setPages((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const updated = [...current];
      const first = updated[index];
      const second = updated[target];
      if (!first || !second) return current;
      updated[index] = second;
      updated[target] = first;
      return updated;
    });
  }

  function addPage() {
    setError("");
    setDraft(null);
    setStage("camera");
  }

  function removeSelected() {
    const remaining = pages.filter((page) => page.id !== selectedId);
    setPages(remaining);
    setSelectedId(remaining[selectedIndex]?.id ?? remaining.at(-1)?.id ?? null);
    setError("");
  }

  async function finish() {
    if (saving) return;
    const name = title.trim();
    const validation = validateTitle(name);
    setNameError(validation);
    if (validation || !pages.length) return;
    setError("");
    setSaving(true);
    try {
      const file = scanPdf(pages, name);
      const invalid = validateUploadFiles([file]);
      if (invalid) {
        setError(`${invalid} Remove some pages to save this scan.`);
        return;
      }
      await onFinish(file, name);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "duplicate_title") {
        setNameError(failure.message);
      } else {
        setError(errorMessage(failure));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="document-scanner-heading"
      className="m-auto max-h-[94dvh] w-[min(96vw,62rem)] max-w-none overflow-y-auto overscroll-contain rounded-control border border-field bg-surface p-4 text-ink shadow-xl backdrop:bg-black/55 sm:p-6"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy && !saving) onClose();
      }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="document-scanner-heading" className="text-xl font-semibold">
          Scan Document
        </h2>
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy || saving}>
          Close scanner
        </Button>
      </div>
      {error && (
        <div className="mb-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {stage === "camera" && (
        <>
          <Camera
            onCapture={captured}
            onPhoto={choosePhoto}
            automatic={automatic}
            onAutomaticChange={setAutomatic}
          />
          {pages.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              className="mt-3"
              disabled={busy}
              onClick={() => {
                setStage("review");
              }}
            >
              Review pages ({pages.length})
            </Button>
          )}
        </>
      )}
      {stage === "edit" && draft && (
        <PageEditor
          draft={draft}
          onChange={setDraft}
          onAccept={() => void keepPage()}
          onRetake={addPage}
          busy={busy}
        />
      )}
      {stage === "review" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              Document preview ({pages.length} {pages.length === 1 ? "page" : "pages"})
            </h3>
            <Button type="button" variant="secondary" onClick={addPage} disabled={saving}>
              Add page
            </Button>
          </div>
          {selected && (
            <>
              <PageImage key={selected.id} jpeg={selected.jpeg} number={selectedIndex + 1} />
              <ol aria-label="Scanned pages" className="flex gap-2 overflow-x-auto p-1">
                {pages.map((page, index) => (
                  <li key={page.id} className="shrink-0">
                    <button
                      type="button"
                      aria-label={`Preview page ${String(index + 1)}`}
                      aria-pressed={page.id === selectedId}
                      disabled={saving}
                      className="grid w-20 justify-items-center gap-1 rounded-control border border-field p-2 text-sm aria-pressed:border-thread aria-pressed:bg-wash aria-pressed:font-semibold"
                      onClick={() => {
                        setSelectedId(page.id);
                      }}
                    >
                      <img src={page.thumbnail} alt="" className="size-14 object-contain" />
                      {index + 1}
                    </button>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Move page ${String(selectedIndex + 1)} earlier`}
                  disabled={saving || selectedIndex === 0}
                  onClick={() => {
                    movePage(selectedIndex, -1);
                  }}
                >
                  Move earlier
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Move page ${String(selectedIndex + 1)} later`}
                  disabled={saving || selectedIndex === pages.length - 1}
                  onClick={() => {
                    movePage(selectedIndex, 1);
                  }}
                >
                  Move later
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  aria-label={`Delete page ${String(selectedIndex + 1)}`}
                  disabled={saving}
                  onClick={removeSelected}
                >
                  Delete page
                </Button>
              </div>
            </>
          )}
          <TextField
            label="Document name"
            name="scan-title"
            value={title}
            error={nameError}
            disabled={saving}
            onChange={(event) => {
              setTitle(event.target.value);
              setNameError(undefined);
            }}
          />
          {saving && <p role="status">Saving your scan to the Library…</p>}
          <Button type="button" disabled={saving || !pages.length} onClick={() => void finish()}>
            Add to Library
          </Button>
        </div>
      )}
    </dialog>
  );
}
