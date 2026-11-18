import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { useLocation, useNavigate, useSearchParams } from "react-router";

import { errorMessage, type Clip, type Stroke } from "../api/client";
import { useBatchEditStrokes, useClip, useCreateClip } from "../api/queries";

import { openPdf, type PdfDocument, type PdfPage, type PdfRegion } from "../lib/pdf";
import {
  FIT_WIDTH,
  levelForZoom,
  nextZoomLevel,
  ZOOM_LEVELS,
  zoomAtLevel,
} from "../lib/readerZoom";
import { readCameFromLibrary, type ReturningToClip } from "../lib/clipReturn";
import { useInView } from "../lib/useInView";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { validatePageNumber } from "../lib/validation";
import { Button } from "./Button";
import { ClipsBoard, ClipsList } from "./ClipsBoard";
import { ClipForm, ClipSelector } from "./ClipTool";
import { MarkupLayer, type MarkupTool } from "./MarkupLayer";
import { NotesColumns } from "./NotesColumns";
import { ProjectSizeBar } from "./ProjectSizeBar";
import { FieldError } from "./TextField";

// Draw a page once it is within one screen of being visible...
const NEAR_SCREEN = "100% 0px";
// ...and call it the current page while it crosses a narrow band around the middle.
// A zero-height IntersectionObserver root is unreliable in Safari on iPad.
const MIDDLE_LINE = "-49% 0px -49% 0px";

// Until a page has loaded we only know page 1's shape; US Letter is the guess before that.
const LETTER_ASPECT = { width: 612, height: 792 };

// The pen's colour until she picks another, and its thickness as a share of the page's
// width: about 3 pixels on a page that fills an iPad held upright.
// Draw mode's Next and Previous: how much of a tall page stays on screen between steps,
// and the gap left above a page brought to the top.
const PAGE_STEP_OVERLAP_PX = 48;
const PAGE_STEP_GAP_PX = 8;

const DEFAULT_PEN_COLOR = "#d81b60";
const PEN_WIDTH = 0.004;

// Quick, accessible choices for common annotation colours. A custom picker remains
// available so users are not restricted to these swatches.
const PEN_COLOURS = [
  { label: "Black", value: "#202020" },
  { label: "Rose", value: DEFAULT_PEN_COLOR },
  { label: "Red", value: "#e53935" },
  { label: "Yellow", value: "#f9a825" },
  { label: "Green", value: "#43a047" },
  { label: "Blue", value: "#1e88e5" },
  { label: "Purple", value: "#8e24aa" },
] as const;

// Pen thickness is normalized to page width, exactly as the backend stores it.
const MIN_PEN_WIDTH = 0.0005;
const MAX_PEN_WIDTH = 0.05;
const DEFAULT_ERASER_SIZE = 24;

/** One reversible edit, including its saved replacement fragments. */
type MarkupAction = { removed: Stroke[]; added: Stroke[] };

// The pinch preview owns only these inline styles. Clear them together when a
// gesture ends, is cancelled, or the viewer unmounts.
function clearGesturePreview(frame: HTMLElement, stack: HTMLElement): void {
  stack.style.removeProperty("width");
  stack.style.removeProperty("transform");
  stack.style.removeProperty("transform-origin");
  stack.style.removeProperty("will-change");
  frame.style.removeProperty("width");
  frame.style.removeProperty("height");
}

type Opened = { status: "opening" } | { status: "ready"; doc: PdfDocument } | { status: "failed" };

/**
 * Where "Show in PDF" sends her (backlog item 8): a page, and the clip to outline on
 * it. The whiteboard hands over the clip itself; a link from outside the pattern
 * carries only its id, and the clip is read from the API.
 */
interface SourceTarget {
  pageNumber: number;
  clipId: number;
  clip: Clip | null;
}

/** What the pages show for a jump: the clip to outline, and what to tell her. */
interface SourceView {
  pageNumber: number;
  clip: Clip | null;
  message: string;
}

/**
 * Where "Back to clips" takes her after "Show in PDF": the whiteboard, or the library
 * results she came from. Either way that clip is brought back into view.
 */
type ReturnTo = { to: "board"; clipId: number } | { to: "library"; from: string; clipId: number };

/** A link's `?page=&clip=`, or null when it has no usable target. */
function readSourceTarget(params: URLSearchParams): SourceTarget | null {
  const pageNumber = Number(params.get("page"));
  const clipId = Number(params.get("clip"));
  if (!Number.isInteger(pageNumber) || pageNumber < 1) return null;
  if (!Number.isInteger(clipId) || clipId < 1) return null;
  return { pageNumber, clipId, clip: null };
}

/**
 * A pattern's PDF and its clips. She switches between the full PDF, with every page
 * top to bottom (only the pages near the screen are drawn), and the Clips view.
 */
export function PdfViewer({
  file,
  patternId,
  initialPage,
  onPageChange,
}: {
  file: Blob;
  patternId: number;
  initialPage: number;
  onPageChange: (page: number) => void;
}) {
  // A new key starts a fresh attempt at opening the file.
  const [attempt, setAttempt] = useState(0);
  return (
    <OpenedPdf
      key={attempt}
      file={file}
      patternId={patternId}
      initialPage={initialPage}
      onPageChange={onPageChange}
      onRetry={() => {
        setAttempt((n) => n + 1);
      }}
    />
  );
}

function OpenedPdf({
  file,
  patternId,
  initialPage,
  onPageChange,
  onRetry,
}: {
  file: Blob;
  patternId: number;
  initialPage: number;
  onPageChange: (page: number) => void;
  onRetry: () => void;
}) {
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
        Opening the file…
      </p>
    );
  }
  if (opened.status === "failed") {
    return (
      <div role="alert" className="space-y-3">
        <p>
          We couldn’t open this file. It may be damaged or password-protected. Try opening it in
          another PDF reader to check.
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <Workspace
      doc={opened.doc}
      patternId={patternId}
      initialPage={initialPage}
      onPageChange={onPageChange}
    />
  );
}

/** The PDF and the Clips view take turns: the product owner wants one at a time. */
function Workspace({
  doc,
  patternId,
  initialPage,
  onPageChange,
}: {
  doc: PdfDocument;
  patternId: number;
  initialPage: number;
  onPageChange: (page: number) => void;
}) {
  const online = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // A clip to go back to, from "Show in PDF" on the whiteboard or a link from the library.
  const [target, setTarget] = useState(() => readSourceTarget(searchParams));
  // Read once: the link's state is dropped with its `?page=&clip=` below, so a reload
  // does not offer to go back.
  const [returnTo, setReturnTo] = useState<ReturnTo | null>(() => {
    const library = target ? readCameFromLibrary(location.state) : null;
    return library ? { to: "library", ...library } : null;
  });
  // The whiteboard clip to bring back into view when the board next opens.
  const [restoreClipId, setRestoreClipId] = useState<number | null>(null);
  // Opening Clips always starts in List View. Whiteboard placement remains saved
  // by the existing API independently of this temporary display preference.
  const [clipLayout, setClipLayout] = useState<"list" | "whiteboard">("list");
  const [view, setView] = useState<"pdf" | "clips">(() =>
    target ? "pdf" : readViewerView(patternId),
  );
  // Offline snapshots contain the PDF and typed notes, not clip/markup data.
  const selectedView = online ? view : "pdf";
  const fetchedClip = useClip(patternId, target && !target.clip ? target.clipId : null);

  useEffect(() => {
    saveViewerView(patternId, view);
  }, [patternId, view]);

  // A link's target is used once. Without this, reloading the tab would jump back to the
  // clip instead of resuming where she was. Same path, so nothing asks to save her place.
  useEffect(() => {
    if (!searchParams.has("page") && !searchParams.has("clip")) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("page");
        next.delete("clip");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  let source: SourceView | null = null;
  if (target) {
    const clip = target.clip ?? fetchedClip.data ?? null;
    const page = String(target.pageNumber);
    // A clip from another page is not outlined on this one.
    const shown = clip?.page_number === target.pageNumber ? clip : null;
    source = {
      pageNumber: target.pageNumber,
      clip: shown,
      message: shown
        ? `Showing “${shown.title ?? "Untitled clip"}” on page ${page}.`
        : fetchedClip.isError || clip
          ? `We couldn’t show that clip. ${fetchedClip.isError ? `${errorMessage(fetchedClip.error)} ` : ""}This is page ${page}.`
          : `Finding your clip on page ${page}…`,
    };
  }

  function backToClips(back: ReturnTo) {
    if (back.to === "library") {
      // Leaving the pattern, so "Save your place?" asks first, as every way out does.
      const state: ReturningToClip = { focusClipId: back.clipId };
      void navigate(back.from, { state });
      return;
    }
    setTarget(null);
    setReturnTo(null);
    setRestoreClipId(back.clipId);
    setClipLayout("list");
    setView("clips");
  }

  // The board is only there online; the library is a page like any other.
  const offerBack = returnTo && (returnTo.to === "library" || online) ? returnTo : null;

  function showClips() {
    setClipLayout("list");
    setView("clips");
    // Coming back to the PDF resumes where she was, not at the last clip.
    setTarget(null);
    // Switching views herself ends the trip: no Back to clips, a plain board.
    setReturnTo(null);
    setRestoreClipId(null);
  }

  return (
    <div>
      {/* In PDF mode the view switch lives inside the sticky reader toolbar. */}
      {selectedView === "clips" && (
        <div role="group" aria-label="View" className="mb-4 flex gap-2">
          <ViewButton
            pressed={false}
            onClick={() => {
              setView("pdf");
            }}
          >
            File
          </ViewButton>
          <ViewButton pressed onClick={showClips}>
            Clips
          </ViewButton>
        </div>
      )}
      {selectedView === "pdf" ? (
        <PdfPages
          doc={doc}
          patternId={patternId}
          initialPage={target?.pageNumber ?? initialPage}
          source={source}
          onShowPdf={() => {
            setView("pdf");
          }}
          onShowClips={online ? showClips : null}
          onBackToClips={
            offerBack
              ? () => {
                  backToClips(offerBack);
                }
              : null
          }
          onPageChange={onPageChange}
        />
      ) : (
        <div>
          <div role="group" aria-label="Clip layout" className="mb-4 flex gap-2">
            <ViewButton
              pressed={clipLayout === "list"}
              onClick={() => {
                setClipLayout("list");
              }}
            >
              List
            </ViewButton>
            <ViewButton
              pressed={clipLayout === "whiteboard"}
              onClick={() => {
                setClipLayout("whiteboard");
              }}
            >
              Whiteboard
            </ViewButton>
          </div>
          {clipLayout === "list" ? (
            <ClipsList
              doc={doc}
              patternId={patternId}
              restoreClipId={restoreClipId}
              onShowInPdf={(clip) => {
                setTarget({ pageNumber: clip.page_number, clipId: clip.id, clip });
                setReturnTo({ to: "board", clipId: clip.id });
                setView("pdf");
              }}
            />
          ) : (
            <ClipsBoard
              doc={doc}
              patternId={patternId}
              restoreClipId={restoreClipId}
              onShowInPdf={(clip) => {
                setTarget({ pageNumber: clip.page_number, clipId: clip.id, clip });
                setReturnTo({ to: "board", clipId: clip.id });
                setView("pdf");
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** A toggle button. Its pressed state shows in its border too, never color alone. */
function ViewButton({
  pressed,
  onClick,
  children,
  compact = false,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <Button
      variant={pressed ? "primary" : "secondary"}
      aria-pressed={pressed}
      className={`${pressed ? "underline decoration-2 underline-offset-4" : ""} ${
        compact ? "!min-h-9 !px-2 text-sm" : ""
      }`}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

interface Selection {
  pageNumber: number;
  region: PdfRegion;
}

function viewerPreferenceKey(patternId: number, preference: string) {
  return `pattern-clipper:pattern:${String(patternId)}:${preference}`;
}

function readViewerValue(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readViewerPreference(key: string): boolean {
  return readViewerValue(key) === "true";
}

function saveViewerValue(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The viewer still works if browser storage is unavailable.
  }
}

function saveViewerPreference(key: string, value: boolean) {
  saveViewerValue(key, String(value));
}

function viewerViewKey(patternId: number) {
  return `pattern-clipper:pattern:${String(patternId)}:view`;
}

function readViewerView(patternId: number): "pdf" | "clips" {
  if (new URLSearchParams(window.location.search).get("view") === "clips") return "clips";
  try {
    return window.localStorage.getItem(viewerViewKey(patternId)) === "clips" ? "clips" : "pdf";
  } catch {
    return "pdf";
  }
}

function saveViewerView(patternId: number, view: "pdf" | "clips") {
  try {
    window.localStorage.setItem(viewerViewKey(patternId), view);
  } catch {
    // The viewer still works if browser storage is unavailable.
  }
}

function PdfPages({
  doc,
  patternId,
  initialPage,
  source,
  onShowPdf,
  onShowClips,
  onBackToClips,
  onPageChange,
}: {
  doc: PdfDocument;
  patternId: number;
  initialPage: number;
  /** Set when she arrived with "Show in PDF"; `initialPage` is then the clip's page. */
  source: SourceView | null;
  onShowPdf: () => void;
  /** Offline reading has no Clips view. */
  onShowClips: (() => void) | null;
  /** Back to where she pressed "Show in PDF"; null when she didn't come that way. */
  onBackToClips: (() => void) | null;
  onPageChange: (page: number) => void;
}) {
  const online = useOnlineStatus();
  const [startingPage] = useState(() => Math.min(Math.max(initialPage, 1), doc.pageCount));
  // A jump straight here is answered once: the outline and message go when she moves
  // off the page or picks up the clip or draw tool. Another jump mounts afresh.
  const [sourceDismissed, setSourceDismissed] = useState(false);
  const outlineRef = useRef<HTMLDivElement>(null);
  const sourceMessageRef = useRef<HTMLParagraphElement>(null);
  const notesPreferenceKey = viewerPreferenceKey(patternId, "editNotes");
  const notesHiddenPreferenceKey = viewerPreferenceKey(patternId, "notesHidden");
  const sideNotesHiddenPreferenceKey = viewerPreferenceKey(patternId, "sideNotesHidden");
  const clippingPreferenceKey = viewerPreferenceKey(patternId, "clipping");
  const [aspect, setAspect] = useState(LETTER_ASPECT);
  const [current, setCurrent] = useState(startingPage);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(() => {
    const saved = readViewerValue(viewerPreferenceKey(patternId, "zoom"));
    if (saved === null) return FIT_WIDTH;
    const value = Number(saved);
    return Number.isFinite(value) && value >= 0 && value <= ZOOM_LEVELS.length - 1
      ? value
      : FIT_WIDTH;
  });
  const zoom = zoomAtLevel(zoomLevel);
  // During a pinch the existing canvas is scaled visually. It is rendered at the
  // final resolution only when the fingers lift, avoiding dozens of PDF.js renders.
  const [rasterZoom, setRasterZoom] = useState(zoom);
  const zoomRef = useRef(zoomLevel);
  useLayoutEffect(() => {
    zoomRef.current = zoomLevel;
  }, [zoomLevel]);
  const viewportRef = useRef<HTMLDivElement>(null);
  // A fixed-size page stack can be scaled on the compositor without changing the
  // page layout or asking PDF.js to draw a new bitmap for every touchmove.
  const gestureFrameRef = useRef<HTMLDivElement>(null);
  const pageStackRef = useRef<HTMLDivElement>(null);
  const navigation = useRef({ active: false, version: 0 });
  const [gestureVersion, setGestureVersion] = useState(0);
  const currentPageRef = useRef(current);
  useLayoutEffect(() => {
    currentPageRef.current = current;
  }, [current]);
  const pinch = useRef<{
    fingerIds: [number, number];
    pinching: boolean;
    distance: number;
    startZoom: number;
    lastLevel: number;
    figure: HTMLElement;
    x: number;
    y: number;
    targetX: number;
    targetY: number;
    stackLeft: number;
    stackTop: number;
    anchorX: number;
    anchorY: number;
  } | null>(null);
  // The anchor is restored after React lays out the final zoom, not on each move.
  const zoomCommitAnchor = useRef<{
    figure: HTMLElement;
    x: number;
    y: number;
    targetX: number;
    targetY: number;
  } | null>(null);
  // Pages crossing the middle of the screen right now. Usually one; none while the gap
  // between two pages is there, and then the current page stays what it was.
  const centered = useRef(new Set<number>());
  const figures = useRef(new Map<number, HTMLElement>());
  // The page to bring back into view once a new zoom level has been laid out.
  const keepInView = useRef<number | null>(null);

  // The clip tool: whether it is on, the box she has drawn, and the last save.
  const [clipping, setClipping] = useState(() => readViewerPreference(clippingPreferenceKey));
  const [selection, setSelection] = useState<Selection | null>(null);
  const [focusForm, setFocusForm] = useState(0);
  const [saved, setSaved] = useState(false);
  const createClip = useCreateClip(patternId);
  const clipHintId = useId();

  // Reader controls must survive sign-out and sign-in on the same device.
  // Draw and clip are mutually exclusive; the last selected control is persisted.
  const [drawing, setDrawing] = useState(() =>
    readViewerPreference(viewerPreferenceKey(patternId, "drawing")),
  );
  const [tool, setTool] = useState<MarkupTool>(() =>
    readViewerValue(viewerPreferenceKey(patternId, "tool")) === "eraser" ? "eraser" : "pen",
  );
  const [penColor, setPenColor] = useState(() => {
    const saved = readViewerValue(viewerPreferenceKey(patternId, "penColor"));
    return saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved : DEFAULT_PEN_COLOR;
  });
  const [penWidth, setPenWidth] = useState(() => {
    const saved = Number(readViewerValue(viewerPreferenceKey(patternId, "penWidth")));
    return Number.isFinite(saved) && saved >= MIN_PEN_WIDTH && saved <= MAX_PEN_WIDTH
      ? saved
      : PEN_WIDTH;
  });
  const [eraserSize, setEraserSize] = useState(() => {
    const saved = Number(readViewerValue(viewerPreferenceKey(patternId, "eraserSize")));
    return Number.isFinite(saved) && saved >= 8 && saved <= 80 ? saved : DEFAULT_ERASER_SIZE;
  });
  const [showPalette, setShowPalette] = useState(false);
  const [pickFromPdf, setPickFromPdf] = useState(false);
  const [hexDraft, setHexDraft] = useState(penColor);
  function selectPenColor(value: string) {
    setPenColor(value);
    setHexDraft(value);
  }
  const paletteToggleRef = useRef<HTMLButtonElement>(null);
  const paletteId = useId();
  // What Undo takes back, newest last. It lasts while the pattern is open.
  const [history, setHistory] = useState<MarkupAction[]>([]);
  const [redoStack, setRedoStack] = useState<MarkupAction[]>([]);
  const [markupError, setMarkupError] = useState<string | null>(null);
  // All pages share one lock: an unfinished pen/eraser gesture and its server
  // save must complete before another edit, Undo, or Redo can begin.
  const editLock = useRef(false);
  const [editPending, setEditPending] = useState(false);
  const beginEdit = useCallback(() => {
    if (editLock.current) return false;
    editLock.current = true;
    setEditPending(true);
    return true;
  }, []);
  const endEdit = useCallback(() => {
    editLock.current = false;
    setEditPending(false);
  }, []);
  const batchEdit = useBatchEditStrokes(patternId);
  const drawHintId = useId();
  const moreId = useId();
  // Whether the secondary page-jump and zoom controls are unfolded.
  const [showMore, setShowMore] = useState(() =>
    readViewerPreference(viewerPreferenceKey(patternId, "more")),
  );
  const colorId = useId();
  const changingHistory = editPending;

  const onDrawn = useCallback((stroke: Stroke) => {
    setMarkupError(null);
    setHistory((h) => [...h, { removed: [], added: [stroke] }]);
    setRedoStack([]);
  }, []);

  const onErased = useCallback((removed: Stroke[], added: Stroke[]) => {
    setMarkupError(null);
    setHistory((h) => [...h, { removed, added }]);
    setRedoStack([]);
  }, []);

  function undo() {
    const last = history.at(-1);
    if (!last || !beginEdit()) return;
    setMarkupError(null);
    void batchEdit
      .mutateAsync({
        erase_ids: last.added.map((stroke) => stroke.id),
        restore_ids: last.removed.map((stroke) => stroke.id),
      })
      .then(() => {
        setHistory((h) => (h.at(-1) === last ? h.slice(0, -1) : h));
        setRedoStack((stack) => [...stack, last]);
      })
      .catch((error: unknown) => {
        setMarkupError(`Undo didn’t work. ${errorMessage(error)}`);
      })
      .finally(endEdit);
  }

  function redo() {
    const last = redoStack.at(-1);
    if (!last || !beginEdit()) return;
    setMarkupError(null);
    void batchEdit
      .mutateAsync({
        erase_ids: last.removed.map((stroke) => stroke.id),
        restore_ids: last.added.map((stroke) => stroke.id),
      })
      .then(() => {
        setRedoStack((stack) => (stack.at(-1) === last ? stack.slice(0, -1) : stack));
        setHistory((h) => [...h, last]);
      })
      .catch((error: unknown) => {
        setMarkupError(`Redo didn’t work. ${errorMessage(error)}`);
      })
      .finally(endEdit);
  }

  function toggleDrawing() {
    setDrawing(!drawing);
    setMarkupError(null);
    if (drawing) setShowPalette(false);
    if (!drawing) {
      setSourceDismissed(true);
      // One tool at a time: drawing and clipping both take over a drag on the page.
      setClipping(false);
      setSelection(null);
      setSaved(false);
      createClip.reset();
    }
  }

  // Notes are always on show; Edit notes adds the buttons that change them.
  const [editingNotes, setEditingNotes] = useState(() => readViewerPreference(notesPreferenceKey));
  // Narrow screens: she can fold the notes sheet down to its tab bar.
  const [notesHidden, setNotesHidden] = useState(() =>
    readViewerPreference(notesHiddenPreferenceKey),
  );
  // Wide screens: temporarily dedicate the entire workspace to the PDF.
  // This is separate from the mobile bottom-sheet preference.
  const [sideNotesHidden, setSideNotesHidden] = useState(
    () => !editingNotes && readViewerPreference(sideNotesHiddenPreferenceKey),
  );

  useEffect(() => {
    saveViewerPreference(clippingPreferenceKey, clipping);
  }, [clipping, clippingPreferenceKey]);

  useEffect(() => {
    saveViewerPreference(notesPreferenceKey, editingNotes);
  }, [notesPreferenceKey, editingNotes]);

  useEffect(() => {
    saveViewerPreference(notesHiddenPreferenceKey, notesHidden);
  }, [notesHiddenPreferenceKey, notesHidden]);

  useEffect(() => {
    saveViewerPreference(sideNotesHiddenPreferenceKey, sideNotesHidden);
  }, [sideNotesHiddenPreferenceKey, sideNotesHidden]);

  useEffect(() => {
    saveViewerPreference(viewerPreferenceKey(patternId, "drawing"), drawing);
  }, [patternId, drawing]);

  useEffect(() => {
    saveViewerValue(viewerPreferenceKey(patternId, "tool"), tool);
  }, [patternId, tool]);

  useEffect(() => {
    saveViewerValue(viewerPreferenceKey(patternId, "penColor"), penColor);
  }, [patternId, penColor]);

  useEffect(() => {
    saveViewerValue(viewerPreferenceKey(patternId, "penWidth"), String(penWidth));
  }, [patternId, penWidth]);

  useEffect(() => {
    saveViewerValue(viewerPreferenceKey(patternId, "eraserSize"), String(eraserSize));
  }, [patternId, eraserSize]);

  useEffect(() => {
    saveViewerValue(viewerPreferenceKey(patternId, "zoom"), String(zoomLevel));
  }, [patternId, zoomLevel]);

  useEffect(() => {
    saveViewerPreference(viewerPreferenceKey(patternId, "more"), showMore);
  }, [patternId, showMore]);

  function select(pageNumber: number, region: PdfRegion, focusTitle: boolean) {
    setSelection({ pageNumber, region });
    setSaved(false);
    createClip.reset();
    if (focusTitle) setFocusForm((n) => n + 1);
  }

  function cancelSelection() {
    const pageNumber = selection?.pageNumber;
    setSelection(null);
    createClip.reset();
    if (pageNumber !== undefined) focusSelector(pageNumber);
  }

  function focusSelector(pageNumber: number) {
    figures.current.get(pageNumber)?.querySelector<HTMLElement>('[role="application"]')?.focus();
  }

  function saveClip(title: string) {
    if (!selection) return;
    const { pageNumber, region } = selection;
    createClip.mutate(
      { page_number: pageNumber, ...region, title: title.trim() || null },
      {
        onSuccess: () => {
          setSelection(null);
          setSaved(true);
          // Keep the tool on, so she can clip the next piece straight away.
          focusSelector(pageNumber);
        },
      },
    );
  }

  const onCenterChange = useCallback((pageNumber: number, isCentered: boolean) => {
    if (isCentered) centered.current.add(pageNumber);
    else centered.current.delete(pageNumber);
    if (centered.current.size > 0) setCurrent(Math.min(...centered.current));
  }, []);

  const registerFigure = useCallback((pageNumber: number, figure: HTMLElement | null) => {
    if (figure) figures.current.set(pageNumber, figure);
    else figures.current.delete(pageNumber);
  }, []);

  const scrollToPage = useCallback((pageNumber: number) => {
    // Instant, not smooth: a smooth scroll past twenty pages would draw all twenty.
    figures.current.get(pageNumber)?.scrollIntoView({ block: "start" });
  }, []);

  /**
   * Draw mode's Previous and Next. A page taller than the room below the toolbar is
   * shown in screenfuls first: Next brings up the rest of the page before moving on,
   * and Previous goes back to its top before the page before it.
   */
  function stepPage(direction: 1 | -1) {
    const figure = figures.current.get(current);
    if (!figure) return;
    // Where the toolbar's bottom edge is once it has stuck to the top of the screen. At
    // the very top of the pattern it still sits lower, under the title.
    const toolbar = toolbarRef.current;
    const visibleTop = toolbar
      ? (Number.parseFloat(getComputedStyle(toolbar).top) || 0) + toolbar.offsetHeight
      : 0;
    const visibleBottom = window.innerHeight;
    const screenful = Math.max(visibleBottom - visibleTop - PAGE_STEP_OVERLAP_PX, 1);
    const { top, bottom } = figure.getBoundingClientRect();
    const below = top - visibleTop - PAGE_STEP_GAP_PX;
    if (direction === 1 && below > 1 && bottom > visibleBottom + 1) {
      // The page starts lower down the screen: bring its top up first.
      window.scrollBy({ top: below });
      return;
    }
    if (direction === 1 && bottom > visibleBottom + 1) {
      window.scrollBy({ top: Math.min(bottom - visibleBottom, screenful) });
      return;
    }
    if (direction === -1 && top < visibleTop - 1) {
      window.scrollBy({ top: -Math.min(visibleTop - top, screenful) });
      return;
    }
    const next = figures.current.get(current + direction);
    if (!next) return;
    // Its top just below the toolbar, whatever the toolbar's height on this screen.
    window.scrollBy({ top: next.getBoundingClientRect().top - visibleTop - PAGE_STEP_GAP_PX });
  }

  // A jump scrolls even to page 1: the window may still be scrolled down the whiteboard.
  const jumped = source !== null;
  useLayoutEffect(() => {
    if (startingPage !== 1 || jumped) {
      scrollToPage(startingPage);
    }
  }, [startingPage, jumped, scrollToPage]);

  if (source && !sourceDismissed && current !== source.pageNumber) setSourceDismissed(true);
  const shownSource = source && !sourceDismissed ? source : null;
  const outlinedClip = shownSource?.clip ?? null;

  // After the page is at the top: bring the clipped area itself into view, which matters
  // when it sits low on a tall page. Runs again when a clip read from the API arrives.
  useLayoutEffect(() => {
    outlineRef.current?.scrollIntoView({ block: "nearest" });
  }, [outlinedClip?.id]);

  // Focus was on the whiteboard or a link that is now gone; put it on what happened.
  useEffect(() => {
    if (jumped) sourceMessageRef.current?.focus({ preventScroll: true });
  }, [jumped]);

  function showPage(pageNumber: number) {
    setCurrent(pageNumber);
    scrollToPage(pageNumber);
  }

  // The page she is on goes up to the pattern page, which persists on sign-out,
  // browser exit, or when requested for normal navigation.
  useEffect(() => {
    onPageChange(current);
  }, [current, onPageChange]);

  function changeZoom(level: number) {
    keepInView.current = current;
    setZoomLevel(level);
    setRasterZoom(zoomAtLevel(level));
  }

  // Safari's delegated React touch events can be passive. A touch-none drawing
  // surface also cannot switch itself to native two-finger scrolling mid-gesture:
  // touch-action is decided when the first finger lands. Handle two fingers here,
  // on the reader, while leaving one-finger pointer drawing to MarkupLayer.
  useEffect(() => {
    const viewport = viewportRef.current;
    const frame = gestureFrameRef.current;
    const stack = pageStackRef.current;
    if (!viewport || !frame || !stack) return;
    let frameId: number | null = null;
    const midpoint = (a: Touch, b: Touch) => ({
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    });
    const distance = (a: Touch, b: Touch) =>
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const touchPair = (event: TouchEvent, ids: [number, number]) => {
      const touches = Array.from(event.touches);
      const a = touches.find((touch) => touch.identifier === ids[0]);
      const b = touches.find((touch) => touch.identifier === ids[1]);
      return a && b ? ([a, b] as const) : null;
    };
    const paint = () => {
      frameId = null;
      const session = pinch.current;
      if (!session) return;
      const factor = zoomAtLevel(session.lastLevel) / session.startZoom;
      // Pan and zoom in ONE compositor transform relative to the geometry
      // captured at touchstart. Re-measuring a transformed figure, resizing its
      // spacer, and scrolling the page on each frame creates a feedback loop in
      // Safari (visibly shaking the canvas under the user's fingers).
      const dx = session.targetX - session.stackLeft - session.anchorX * factor;
      const dy = session.targetY - session.stackTop - session.anchorY * factor;
      stack.style.transform = `translate3d(${String(dx)}px, ${String(dy)}px, 0) scale(${String(factor)})`;
    };
    const queuePaint = () => {
      if (frameId !== null) return;
      // Real browsers coalesce rapid touch events into one adjustment per frame.
      // The synchronous path only exists for non-visual test environments.
      if (typeof requestAnimationFrame === "function") frameId = requestAnimationFrame(paint);
      else paint();
    };
    const flush = () => {
      if (frameId === null) return;
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
      frameId = null;
      paint();
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length < 2 || pinch.current) return;
      const a = event.touches[0];
      const b = event.touches[1];
      if (!a || !b) return;
      const middle = midpoint(a, b);
      const target = event.target instanceof Element ? event.target : null;
      const figure = (target?.closest("figure") ??
        (typeof document.elementFromPoint === "function"
          ? document.elementFromPoint(middle.x, middle.y)?.closest("figure")
          : null) ??
        figures.current.get(currentPageRef.current)) as HTMLElement | null;
      if (!figure) return;
      const rect = figure.getBoundingClientRect();
      const stackRect = stack.getBoundingClientRect();
      const layoutWidth = stackRect.width || viewport.clientWidth || 1;
      const startZoom = zoomAtLevel(zoomRef.current);
      pinch.current = {
        fingerIds: [a.identifier, b.identifier],
        pinching: false,
        distance: Math.max(distance(a, b), 1),
        startZoom,
        lastLevel: zoomRef.current,
        figure,
        x: rect.width ? (middle.x - rect.left) / rect.width : 0.5,
        y: rect.height ? (middle.y - rect.top) / rect.height : 0.5,
        targetX: middle.x,
        targetY: middle.y,
        stackLeft: stackRect.left,
        stackTop: stackRect.top,
        anchorX: middle.x - stackRect.left,
        anchorY: middle.y - stackRect.top,
      };
      // Lock the underlying drawing and clipping pointers before the second
      // finger can cause a pointerup/lostcapture to save an unfinished edit.
      navigation.current.active = true;
      navigation.current.version += 1;
      setGestureVersion(navigation.current.version);
      stack.style.width = `${String(layoutWidth)}px`;
      stack.style.transformOrigin = "top left";
      stack.style.willChange = "transform";
      if (event.cancelable) event.preventDefault();
    };
    const move = (event: TouchEvent) => {
      if (!pinch.current && event.touches.length >= 2) start(event);
      const session = pinch.current;
      if (!session || event.touches.length < 2) {
        // Do not restart a stroke until *all* fingers have lifted.
        if (navigation.current.active && event.cancelable) event.preventDefault();
        return;
      }
      const pair = touchPair(event, session.fingerIds);
      if (!pair) {
        if (event.cancelable) event.preventDefault();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const middle = midpoint(pair[0], pair[1]);
      session.targetX = middle.x;
      session.targetY = middle.y;
      const ratio = distance(pair[0], pair[1]) / session.distance;
      // Two fingers moving together should scroll, not accidentally zoom from
      // small changes in finger spacing. Once an intentional pinch begins, its
      // scale remains continuous even if the fingers move back toward each other.
      if (Math.abs(ratio - 1) > 0.03) session.pinching = true;
      session.lastLevel = session.pinching
        ? levelForZoom(session.startZoom * ratio)
        : zoomRef.current;
      queuePaint();
    };
    const end = (event: TouchEvent) => {
      if (event.touches.length < 2 && pinch.current) {
        flush();
        const session = pinch.current;
        pinch.current = null;
        const anchor = {
          figure: session.figure,
          x: session.x,
          y: session.y,
          targetX: session.targetX,
          targetY: session.targetY,
        };
        if (Math.abs(session.lastLevel - zoomRef.current) > 0.0001) {
          zoomCommitAnchor.current = anchor;
          // Exactly one React layout update and one high-resolution PDF render,
          // after the fingers lift instead of on every touchmove.
          setZoomLevel(session.lastLevel);
          setRasterZoom(zoomAtLevel(session.lastLevel));
        } else {
          // Pure two-finger panning follows the same stable visual transform;
          // transfer the offset to real scrolling only after fingers lift.
          clearGesturePreview(frame, stack);
          const rect = anchor.figure.getBoundingClientRect();
          viewport.scrollLeft += rect.left + rect.width * anchor.x - anchor.targetX;
          window.scrollBy({ top: rect.top + rect.height * anchor.y - anchor.targetY });
        }
      }
      if (event.touches.length === 0) navigation.current.active = false;
    };
    // iOS Safari also fires its legacy gesture events. Prevent page-level zoom
    // in the PDF region so the browser never competes with the reader's zoom.
    const preventNativePinch = (event: Event) => {
      if (event.cancelable) event.preventDefault();
    };
    viewport.addEventListener("touchstart", start, { passive: false, capture: true });
    viewport.addEventListener("touchmove", move, { passive: false, capture: true });
    viewport.addEventListener("touchend", end, { capture: true });
    viewport.addEventListener("touchcancel", end, { capture: true });
    viewport.addEventListener("gesturestart", preventNativePinch, { passive: false });
    viewport.addEventListener("gesturechange", preventNativePinch, { passive: false });
    return () => {
      if (frameId !== null && typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(frameId);
      pinch.current = null;
      clearGesturePreview(frame, stack);
      viewport.removeEventListener("touchstart", start, true);
      viewport.removeEventListener("touchmove", move, true);
      viewport.removeEventListener("touchend", end, true);
      viewport.removeEventListener("touchcancel", end, true);
      viewport.removeEventListener("gesturestart", preventNativePinch);
      viewport.removeEventListener("gesturechange", preventNativePinch);
    };
  }, []);

  // Restore the exact point under the fingers after the final page widths have
  // been laid out. This is one correction at gesture end, not repeated reflows.
  useLayoutEffect(() => {
    const anchor = zoomCommitAnchor.current;
    const viewport = viewportRef.current;
    const frame = gestureFrameRef.current;
    const stack = pageStackRef.current;
    if (anchor && viewport && frame && stack) {
      zoomCommitAnchor.current = null;
      clearGesturePreview(frame, stack);
      const rect = anchor.figure.getBoundingClientRect();
      viewport.scrollLeft += rect.left + rect.width * anchor.x - anchor.targetX;
      window.scrollBy({ top: rect.top + rect.height * anchor.y - anchor.targetY });
      return;
    }
    if (keepInView.current === null) return;
    scrollToPage(keepInView.current);
    keepInView.current = null;
  }, [zoom, scrollToPage]);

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

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;

    const updateToolbarHeight = () => {
      setToolbarHeight(toolbar.offsetHeight);
    };

    updateToolbarHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateToolbarHeight);
      return () => {
        window.removeEventListener("resize", updateToolbarHeight);
      };
    }

    const observer = new ResizeObserver(updateToolbarHeight);
    observer.observe(toolbar);

    return () => {
      observer.disconnect();
    };
  }, []);

  const pageNumbers = Array.from({ length: doc.pageCount }, (_, i) => i + 1);
  const progress = Math.round((current / doc.pageCount) * 100);

  return (
    // The shared workspace is wide enough for the PDF and both notes columns.
    // Avoid negative margins: they can overflow the viewport on intermediate widths.
    <div
      className="min-w-0 w-full"
      style={
        {
          "--pdf-toolbar-height": `${String(toolbarHeight)}px`,
        } as CSSProperties
      }
    >
      <div
        ref={toolbarRef}
        className={`${showPalette || showMore ? "z-[50]" : "z-40"} sticky top-[var(--app-header-height)] flex min-w-0 flex-col gap-0.5 rounded-b-md border-x border-b border-ink/10 bg-paper/95 px-1.5 py-0.5 shadow-sm backdrop-blur sm:px-2 2xl:flex-row 2xl:items-center 2xl:gap-2`}
      >
        {/* Keep the reading bar to one row on a desktop and two on a phone. More
          opens the less frequent page-jump and zoom controls only when needed. */}
        <div
          role="toolbar"
          aria-label="Reader controls"
          className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap py-0.5 2xl:shrink-0"
        >
          <div
            role="group"
            aria-label="View"
            className="flex shrink-0 gap-0.5 rounded-md bg-ink/5 p-0.5"
          >
            <ViewButton pressed compact onClick={onShowPdf}>
              File
            </ViewButton>
            {onShowClips && (
              <ViewButton pressed={false} compact onClick={onShowClips}>
                Clips
              </ViewButton>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <div className="hidden lg:block">
              <Button
                variant={sideNotesHidden ? "primary" : "secondary"}
                className="!min-h-9 !px-2 text-sm"
                aria-pressed={sideNotesHidden}
                disabled={editingNotes}
                title={editingNotes ? "Finish editing notes before hiding them" : undefined}
                onClick={() => {
                  setSideNotesHidden((hidden) => !hidden);
                }}
              >
                {sideNotesHidden ? "Show side notes" : "Focus file"}
              </Button>
            </div>
            {online && (
              <Button
                variant={editingNotes ? "primary" : "secondary"}
                aria-pressed={editingNotes}
                className={`!min-h-9 !px-2 text-sm ${editingNotes ? "underline decoration-2 underline-offset-4" : ""}`}
                onClick={() => {
                  const next = !editingNotes;
                  setEditingNotes(next);
                  if (next) setSideNotesHidden(false);
                }}
              >
                Edit notes
              </Button>
            )}
            {online && (
              <Button
                variant={drawing ? "primary" : "secondary"}
                aria-pressed={drawing}
                className={`!min-h-9 !px-2 text-sm ${drawing ? "underline decoration-2 underline-offset-4" : ""}`}
                onClick={toggleDrawing}
              >
                Draw
              </Button>
            )}
            {/* Clip remains keyboard-accessible in the compact reader rail. */}
            {online && (
              <Button
                variant={clipping ? "primary" : "secondary"}
                aria-pressed={clipping}
                className={`!min-h-9 !px-2 text-sm ${clipping ? "underline decoration-2 underline-offset-4" : ""}`}
                onClick={() => {
                  if (!clipping) {
                    setDrawing(false);
                    setSourceDismissed(true);
                  }
                  setClipping(!clipping);
                  setSelection(null);
                  setSaved(false);
                  createClip.reset();
                }}
                onKeyDown={(event) => {
                  // The compact toolbar places More after Clip. Keep the page
                  // directly reachable with one Tab when clipping is enabled.
                  if (event.key !== "Tab" || event.shiftKey || !clipping) return;
                  const firstPage = viewportRef.current?.querySelector<HTMLElement>(
                    '[role="application"][aria-label^="Select an area on page"]',
                  );
                  if (firstPage) {
                    event.preventDefault();
                    firstPage.focus();
                  }
                }}
              >
                Clip an area
              </Button>
            )}
          </div>
          <Button
            variant="secondary"
            className="shrink-0 !min-h-9 !px-2 text-xs"
            aria-expanded={showMore}
            aria-controls={moreId}
            onClick={() => {
              setShowMore(!showMore);
              setShowPalette(false);
            }}
          >
            More
          </Button>
          <div
            className="flex shrink-0 items-center gap-1 text-xs text-muted sm:gap-1.5 sm:text-sm"
            aria-label={`Reading progress: ${String(progress)}%`}
          >
            {drawing ? (
              // In draw mode a finger on a page draws, so these move through the pattern.
              <div
                role="group"
                aria-label="Move through the pattern"
                className="flex items-center gap-1"
              >
                <Button
                  variant="secondary"
                  className="!min-h-9 !px-2"
                  aria-label="Previous page"
                  onClick={() => {
                    stepPage(-1);
                  }}
                >
                  <span aria-hidden="true">‹</span>
                </Button>
                <span>
                  Page {current} of {doc.pageCount}
                </span>
                <Button
                  variant="secondary"
                  className="!min-h-9 !px-2"
                  aria-label="Next page"
                  onClick={() => {
                    stepPage(1);
                  }}
                >
                  <span aria-hidden="true">›</span>
                </Button>
              </div>
            ) : (
              <span>
                Page {current} of {doc.pageCount}
              </span>
            )}
            <span className="sr-only">{progress}%</span>
          </div>
        </div>
        {/* Pinned with the reader controls, so the size is on screen on every page. */}
        <div className="min-w-0 border-t border-ink/10 2xl:border-t-0 2xl:border-l 2xl:pl-2">
          <ProjectSizeBar patternId={patternId} />
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-label="Reading progress"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 w-full overflow-hidden rounded-full bg-ink/10"
        >
          <div
            className="h-full rounded-full bg-thread transition-[width] duration-200"
            style={{ width: `${String(progress)}%` }}
          />
        </div>
        <div
          id={moreId}
          hidden={!showMore}
          className={`${showMore ? "flex" : "hidden"} absolute inset-x-2 top-full z-50 max-h-[55dvh] flex-wrap items-center gap-x-3 gap-y-2 overflow-y-auto rounded-md border border-line bg-surface p-3 shadow-card sm:left-auto sm:w-[32rem] sm:max-w-[calc(100vw-1rem)]`}
        >
          <PageJump
            pageCount={doc.pageCount}
            onJump={(pageNumber) => {
              setCurrent(pageNumber);
              scrollToPage(pageNumber);
            }}
          />
          <div role="group" aria-label="Zoom" className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              className="!min-h-9 !px-2 text-sm"
              aria-label="Zoom out"
              disabled={zoomLevel <= 0}
              onClick={() => {
                changeZoom(nextZoomLevel(zoomLevel, -1));
              }}
            >
              <span aria-hidden="true">−</span>
            </Button>
            <p aria-live="polite" className="w-12 text-center text-sm">
              <span className="sr-only">Zoom </span>
              {Math.round(zoom * 100)}%
            </p>
            <Button
              variant="secondary"
              className="!min-h-9 !px-2 text-sm"
              aria-label="Zoom in"
              disabled={zoomLevel >= ZOOM_LEVELS.length - 1}
              onClick={() => {
                changeZoom(nextZoomLevel(zoomLevel, 1));
              }}
            >
              <span aria-hidden="true">+</span>
            </Button>
            <Button
              variant="secondary"
              className="!min-h-9 !px-2 text-sm"
              disabled={Math.abs(zoom - 1) < 0.0001}
              onClick={() => {
                changeZoom(FIT_WIDTH);
              }}
            >
              Fit width
            </Button>
          </div>
        </div>
        {online && clipping && (
          <p id={clipHintId} className="sr-only">
            Drag over the part of a page you want to clip. With a keyboard, Tab to a page and press
            Enter, move the box with the arrow keys, and resize it with Shift and the arrow keys.
          </p>
        )}
        {online && drawing && (
          <div className="relative min-w-0 flex-1 border-t border-ink/10 pt-0.5 2xl:border-l 2xl:border-t-0 2xl:pl-2 2xl:pt-0">
            <div
              role="toolbar"
              aria-label="Drawing tools"
              className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap py-0.5"
            >
              <div role="group" aria-label="Drawing tool" className="flex gap-2">
                <ViewButton
                  compact
                  pressed={tool === "pen"}
                  onClick={() => {
                    setTool("pen");
                  }}
                >
                  Pen
                </ViewButton>
                <ViewButton
                  compact
                  pressed={tool === "eraser"}
                  onClick={() => {
                    setTool("eraser");
                    setPickFromPdf(false);
                  }}
                >
                  Eraser
                </ViewButton>
              </div>
              <Button
                ref={paletteToggleRef}
                variant="secondary"
                className="!min-h-9 !px-2 text-sm"
                aria-expanded={showPalette}
                aria-controls={paletteId}
                onClick={() => {
                  setShowPalette((open) => !open);
                  setShowMore(false);
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-5 w-5 rounded-full border border-ink/25"
                  style={{ backgroundColor: penColor }}
                />
                Colors
              </Button>
              <Button
                variant="secondary"
                className="!min-h-9 !px-2 text-sm"
                disabled={history.length === 0 || changingHistory}
                onClick={undo}
                aria-label="Undo"
                title="Undo"
              >
                <span aria-hidden="true" className="text-lg">
                  ↶
                </span>
              </Button>
              <Button
                variant="secondary"
                className="!min-h-9 !px-2 text-sm"
                disabled={redoStack.length === 0 || changingHistory}
                onClick={redo}
                aria-label="Redo"
                title="Redo"
              >
                <span aria-hidden="true" className="text-lg">
                  ↷
                </span>
              </Button>
              <div
                role="group"
                aria-label="Drawing size"
                className="flex min-w-36 flex-1 items-center gap-1.5 text-xs font-medium sm:min-w-44 sm:max-w-60"
              >
                {tool === "pen" ? (
                  <>
                    <label htmlFor="reader-pen-width" className="shrink-0">
                      Pen size
                    </label>
                    <input
                      id="reader-pen-width"
                      type="range"
                      aria-label="Pen thickness"
                      min={MIN_PEN_WIDTH}
                      max={MAX_PEN_WIDTH}
                      step={0.0005}
                      value={penWidth}
                      onChange={(event) => {
                        setPenWidth(Number(event.target.value));
                      }}
                      className="min-w-16 flex-1 accent-thread"
                    />
                    <output className="w-12 text-right tabular-nums">
                      {(penWidth * 100).toFixed(2)}%
                    </output>
                  </>
                ) : (
                  <>
                    <label htmlFor="reader-eraser-width" className="shrink-0">
                      Eraser size
                    </label>
                    <input
                      id="reader-eraser-width"
                      type="range"
                      aria-label="Eraser size"
                      min={8}
                      max={80}
                      step={2}
                      value={eraserSize}
                      onChange={(event) => {
                        setEraserSize(Number(event.target.value));
                      }}
                      className="min-w-16 flex-1 accent-thread"
                    />
                    <output className="w-10 text-right tabular-nums">{eraserSize}px</output>
                  </>
                )}
              </div>
            </div>
            <div
              id={paletteId}
              hidden={!showPalette}
              className={`${showPalette ? "flex" : "hidden"} absolute inset-x-2 top-full z-50 max-h-[60dvh] flex-wrap items-center gap-x-4 gap-y-2 overflow-y-auto rounded-card border border-line bg-surface p-3 shadow-card sm:left-auto sm:right-3 sm:w-[34rem] sm:max-w-[calc(100vw-2rem)]`}
            >
              <div role="group" aria-label="Quick pen colors" className="flex flex-wrap gap-2">
                {PEN_COLOURS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    aria-label={`Use ${swatch.label} pen`}
                    aria-pressed={penColor.toLowerCase() === swatch.value}
                    title={swatch.label}
                    className={`h-11 w-11 shrink-0 rounded-full border-2 border-white shadow-sm transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-thread sm:h-9 sm:w-9 ${
                      penColor.toLowerCase() === swatch.value
                        ? "ring-2 ring-thread ring-offset-1"
                        : "hover:ring-2 hover:ring-ink/25"
                    }`}
                    style={{ backgroundColor: swatch.value }}
                    onClick={() => {
                      selectPenColor(swatch.value);
                      setTool("pen");
                      setPickFromPdf(false);
                      setShowPalette(false);
                      paletteToggleRef.current?.focus();
                    }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor={colorId} className="text-sm font-medium">
                  Custom
                </label>
                <input
                  id={colorId}
                  aria-label="Color"
                  type="color"
                  value={penColor}
                  onChange={(event) => {
                    selectPenColor(event.target.value);
                    setTool("pen");
                    setPickFromPdf(false);
                  }}
                  className="h-11 w-12 cursor-pointer rounded-md border border-ink/30 bg-white p-1 sm:h-9"
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                Hex
                <input
                  aria-label="Hex pen color"
                  type="text"
                  maxLength={7}
                  inputMode="text"
                  spellCheck={false}
                  value={hexDraft}
                  onChange={(event) => {
                    const candidate = event.target.value;
                    setHexDraft(candidate);
                    if (/^#[0-9a-f]{6}$/i.test(candidate)) {
                      selectPenColor(candidate.toLowerCase());
                      setTool("pen");
                      setPickFromPdf(false);
                    }
                  }}
                  onBlur={() => {
                    if (!/^#[0-9a-f]{6}$/i.test(hexDraft)) setHexDraft(penColor);
                  }}
                  className="min-h-9 w-24 rounded-md border border-ink/30 bg-white px-2 font-mono text-sm"
                />
              </label>
              <Button
                variant={pickFromPdf ? "primary" : "secondary"}
                className="!min-h-9 !px-2 text-sm"
                aria-pressed={pickFromPdf}
                onClick={() => {
                  setTool("pen");
                  setPickFromPdf((active) => !active);
                  setShowPalette(false);
                }}
              >
                Pick from page
              </Button>
              <span className="text-xs text-muted">Or hold on the page for 1 second.</span>
            </div>
            <p id={drawHintId} className="sr-only">
              {tool === "pen"
                ? "Draw on a page with a finger, an Apple Pencil, or the mouse."
                : "Rub over a line to erase it."}{" "}
              Move through the pattern with the arrows beside the page number. On a touch screen,
              pinch or move with two fingers without turning Draw off.
            </p>
          </div>
        )}
        {markupError && (
          <p role="alert" className="basis-full text-sm font-medium text-danger">
            {markupError}
          </p>
        )}
        <p role="status" className="basis-full text-sm empty:hidden">
          {saved ? "Clip saved. Switch to Clips to see it." : ""}
        </p>
        {/* Back to clips outlasts the message: looking around the page is the point. */}
        <div
          className={
            shownSource || onBackToClips
              ? "flex basis-full flex-wrap items-center gap-x-4 gap-y-2"
              : "hidden"
          }
        >
          <p
            ref={sourceMessageRef}
            role="status"
            tabIndex={-1}
            className="text-sm font-medium empty:hidden"
          >
            {shownSource?.message ?? ""}
          </p>
          {onBackToClips && (
            <Button variant="secondary" className="max-sm:px-3" onClick={onBackToClips}>
              Back to clips
            </Button>
          )}
        </div>
      </div>
      {/* Wide screens: selected-project notes left of the pages, other PDF notes right. Narrow
          ones: a sheet along the bottom. */}
      <div
        data-desktop-notes-hidden={sideNotesHidden ? "true" : "false"}
        className={
          sideNotesHidden
            ? "min-w-0"
            : "min-w-0 lg:grid lg:grid-cols-[9.75rem_minmax(0,1fr)_9.75rem] lg:items-start lg:gap-2 2xl:grid-cols-[10.5rem_minmax(0,1fr)_10.5rem] 2xl:gap-3"
        }
      >
        {/* Pages zoomed wider than the column scroll sideways inside this box. While the
          bottom sheet is open, extra space lets the last page scroll up past it. */}
        <div
          ref={viewportRef}
          role="region"
          aria-label="File pages"
          className="mt-4 overflow-x-auto overscroll-contain [touch-action:pan-x_pan-y] [-webkit-overflow-scrolling:touch] [-webkit-touch-callout:none] pb-[45dvh] lg:col-start-2 lg:row-start-1 lg:pb-2"
        >
          <div ref={gestureFrameRef}>
            <div ref={pageStackRef} className="space-y-4">
              {pageNumbers.map((pageNumber) => (
                <PdfPageView
                  key={pageNumber}
                  doc={doc}
                  pageNumber={pageNumber}
                  pageCount={doc.pageCount}
                  placeholderAspect={aspect}
                  zoom={zoom}
                  rasterZoom={rasterZoom}
                  onCenterChange={onCenterChange}
                  registerFigure={registerFigure}
                  renderOverlay={(shape, near) => (
                    <MarkupLayer
                      patternId={patternId}
                      pageNumber={pageNumber}
                      shape={shape}
                      near={near}
                      tool={online && drawing ? tool : null}
                      color={penColor}
                      width={penWidth}
                      eraserRadius={eraserSize / 2}
                      sampleColorOnTap={pickFromPdf}
                      onColorSampled={(sampled) => {
                        selectPenColor(sampled);
                        setTool("pen");
                        setPickFromPdf(false);
                        setShowPalette(false);
                        setMarkupError(null);
                      }}
                      navigation={navigation}
                      gestureVersion={gestureVersion}
                      hintId={drawHintId}
                      onDrawn={onDrawn}
                      onErased={onErased}
                      onError={setMarkupError}
                      beginEdit={beginEdit}
                      endEdit={endEdit}
                    />
                  )}
                >
                  {outlinedClip?.page_number === pageNumber && (
                    <div
                      ref={outlineRef}
                      role="img"
                      aria-label={`Where “${outlinedClip.title ?? "Untitled clip"}” was clipped`}
                      // Dashed, not just coloured. The margins keep it clear of the sticky
                      // toolbar and, on narrow screens, the notes sheet.
                      className={`pointer-events-none absolute scroll-mt-32 rounded-sm border-4 border-dashed border-thread shadow-[0_0_0_2px_white] scroll-mb-[45dvh] lg:scroll-mb-0`}
                      style={{
                        left: `${String(outlinedClip.x * 100)}%`,
                        top: `${String(outlinedClip.y * 100)}%`,
                        width: `${String(outlinedClip.width * 100)}%`,
                        height: `${String(outlinedClip.height * 100)}%`,
                      }}
                    />
                  )}
                  {online && clipping && (
                    <ClipSelector
                      pageNumber={pageNumber}
                      region={selection?.pageNumber === pageNumber ? selection.region : null}
                      hintId={clipHintId}
                      navigation={navigation}
                      gestureVersion={gestureVersion}
                      onSelect={(region) => {
                        // The arrow keys move the box; only a drag sends her on to the title.
                        select(pageNumber, region, false);
                      }}
                      onDrawn={(region) => {
                        select(pageNumber, region, true);
                      }}
                      onConfirm={() => {
                        setFocusForm((n) => n + 1);
                      }}
                      onCancel={cancelSelection}
                    />
                  )}
                  {online && clipping && selection?.pageNumber === pageNumber && (
                    <ClipForm
                      region={selection.region}
                      focusRequest={focusForm}
                      saving={createClip.isPending}
                      serverError={
                        createClip.isError
                          ? `The clip wasn’t saved. ${errorMessage(createClip.error)}`
                          : undefined
                      }
                      onSave={saveClip}
                      onCancel={cancelSelection}
                    />
                  )}
                </PdfPageView>
              ))}
            </div>
          </div>
        </div>
        {/* The sheet sits above the sticky toolbar (z-40): while the toolbar is still in
            the page flow it can lie across the sheet, which would hide the sheet's
            buttons. Scrolling the page brings the toolbar back up to the top. */}
        <NotesColumns
          patternId={patternId}
          currentPage={current}
          editing={editingNotes}
          sheetHidden={notesHidden}
          wideHidden={sideNotesHidden}
          onSheetHiddenChange={setNotesHidden}
          onShowPage={showPage}
        />
      </div>
    </div>
  );
}

/** "Go to page" box. Invalid input never moves the viewer; it explains what to type. */
function PageJump({
  pageCount,
  onJump,
}: {
  pageCount: number;
  onJump: (pageNumber: number) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | undefined>();

  return (
    <>
      <form
        noValidate
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = validatePageNumber(value, pageCount);
          setError(problem);
          if (problem) return;
          onJump(Number(value.trim()));
          setValue("");
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          Go to page
        </label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`min-h-11 w-20 rounded-md border bg-white px-3 py-2 text-base ${
            error ? "border-2 border-danger" : "border-ink/30"
          }`}
        />
        <Button type="submit" variant="secondary" className="px-4">
          Go
        </Button>
      </form>
      {/* Its own row at the bottom of the toolbar, so the controls never jump around. */}
      {error && (
        <div className="order-last basis-full">
          <FieldError id={errorId} message={error} />
        </div>
      )}
    </>
  );
}

interface PdfPageViewProps {
  doc: PdfDocument;
  pageNumber: number;
  pageCount: number;
  placeholderAspect: { width: number; height: number };
  /** Share of the reading column's width the page takes up. */
  zoom: number;
  rasterZoom: number;
  onCenterChange: (pageNumber: number, isCentered: boolean) => void;
  registerFigure: (pageNumber: number, figure: HTMLElement | null) => void;
  /** Her drawings, laid over the page at its own shape. */
  renderOverlay?: (shape: { width: number; height: number }, near: boolean) => ReactNode;
  /** Drawn over the page, such as the clip tool. */
  children?: ReactNode;
}

function PdfPageView({
  doc,
  pageNumber,
  pageCount,
  placeholderAspect,
  zoom,
  rasterZoom,
  onCenterChange,
  registerFigure,
  renderOverlay,
  children,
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

  useLayoutEffect(() => {
    registerFigure(pageNumber, figureRef.current);
    return () => {
      registerFigure(pageNumber, null);
    };
  }, [pageNumber, registerFigure]);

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

  // Draw it while it is near the screen, and again at each new zoom level so it stays
  // sharp. When it scrolls away, shrink the canvas to nothing: a drawn page can take
  // 15 MB of memory, which adds up fast on an iPad.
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
  }, [near, page, rasterZoom]);

  const shape = page ?? placeholderAspect;
  return (
    <figure
      ref={figureRef}
      aria-label={`Page ${String(pageNumber)} of ${String(pageCount)}`}
      // Below 100% the page is centered; above it, the box around the pages scrolls.
      // scroll-mt keeps a page jumped to from hiding under the sticky toolbar.
      className="relative mx-auto scroll-mt-32"
      style={{ width: `${String(zoom * 100)}%` }}
    >
      <canvas
        ref={canvasRef}
        // Start empty: a blank canvas still reserves memory at its default size.
        width={0}
        height={0}
        aria-hidden="true"
        data-pdf-page-canvas
        className="block w-full rounded-sm bg-white shadow-sm ring-1 ring-ink/10"
        style={{ aspectRatio: `${String(shape.width)} / ${String(shape.height)}` }}
      />
      {failed && (
        <p role="alert" className="absolute inset-x-4 top-4 rounded-md bg-white p-3 shadow">
          Page {pageNumber} couldn’t be shown.
        </p>
      )}
      {renderOverlay?.({ width: shape.width, height: shape.height }, near)}
      {children}
    </figure>
  );
}
