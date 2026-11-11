import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { errorMessage, type Clip, type Whiteboard } from "../api/client";
import {
  useClips,
  useDeleteClip,
  useMoveClip,
  useRemoveFromBoard,
  useRenameClip,
  useWhiteboard,
} from "../api/queries";
import {
  boardSize,
  clipSize,
  layoutBoard,
  resizeTo,
  type Size,
  type Spot,
} from "../lib/boardLayout";
import type { PdfDocument, PdfPage } from "../lib/pdf";
import { validateClipTitle } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { ClipPicture } from "./ClipPicture";
import { ClipSidebar, type SidebarDrop } from "./ClipSidebar";
import { ClipDescriptionEditor } from "./ClipDescriptionEditor";
import { TextField } from "./TextField";
import { ClipTagsEditor } from "./ClipTagsEditor";

// Until its page has loaded, guess a US Letter page (in points) for the clip's size.
const LETTER = { width: 612, height: 792 };
// How far one arrow-key press moves a clip on the board, in CSS pixels; Shift moves further.
const KEY_STEP = 16;
const BIG_KEY_STEP = 64;
// The API's limit for a spot on the board.
const MAX_SPOT = 100_000;
// A press that moves less than this is a click, not a drag.
const DRAG_THRESHOLD = 4;
// One + or − press makes a clip this much bigger or smaller.
const RESIZE_KEY_FACTOR = 1.1;
// A clip nearer the top than this opens its toolbar below it instead of above.
const TOOLBAR_ROOM = 180;

/** True while the main button is held (or a finger or pen is down). */
const isPressed = (event: PointerEvent) => (event.buttons & 1) === 1;

const sameSpot = (a: Spot, b: Spot) => a.x === b.x && a.y === b.y;
const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;

const clampSpot = (value: number) => Math.min(Math.max(Math.round(value), 0), MAX_SPOT);

/** What a clip is called: its title, or "Untitled clip", plus its page. */
const clipName = (clip: Clip) => clip.title ?? "Untitled clip";
const clipLabel = (clip: Clip) => `${clipName(clip)}, page ${String(clip.page_number)}`;

/**
 * The pattern's whiteboard (AT-3.5, AT-3.6), with its saved clips in a sidebar beside
 * it. She drags a clip from the sidebar onto the board, where it shows at printed
 * size and she can drag it anywhere and resize it. Where she leaves a clip, and how
 * big, is saved. Clicking a clip opens its name and its Show in file, Rename, Delete
 * and "Remove from board" buttons.
 */
export function ClipsBoard({
  doc,
  patternId,
  restoreClipId = null,
  onShowInPdf,
}: {
  doc: PdfDocument;
  patternId: number;
  /** Coming back with "Back to clips": this clip opens, in view and focused. */
  restoreClipId?: number | null;
  /** Open the PDF at the clip's page with the clip outlined (backlog item 8). */
  onShowInPdf: (clip: Clip) => void;
}) {
  const clips = useClips(patternId);
  const whiteboard = useWhiteboard(patternId);

  if (clips.isPending || whiteboard.isPending) {
    return (
      <p role="status" className="text-muted">
        Loading clips…
      </p>
    );
  }
  if (clips.isError || whiteboard.isError) {
    const retrying = clips.isRefetching || whiteboard.isRefetching;
    return (
      <div role="alert" className="space-y-3">
        <p>We couldn’t load the clips. {errorMessage(clips.error ?? whiteboard.error)}</p>
        <Button
          variant="secondary"
          disabled={retrying}
          onClick={() => {
            if (clips.isError) void clips.refetch();
            if (whiteboard.isError) void whiteboard.refetch();
          }}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }

  const { items, total } = clips.data;
  if (items.length === 0) {
    return (
      <section aria-labelledby="no-clips-heading" className="rounded-md bg-white p-6 shadow-sm">
        <h2 id="no-clips-heading" className="text-lg font-semibold">
          No clips yet
        </h2>
        <p className="mt-2">
          Switch to the file, press “Clip an area”, and drag over the part of a page you want to
          keep.
        </p>
      </section>
    );
  }

  return (
    <Board
      clips={items}
      total={total}
      whiteboard={whiteboard.data}
      doc={doc}
      patternId={patternId}
      restoreClipId={restoreClipId}
      onShowInPdf={onShowInPdf}
    />
  );
}

/**
 * Read-first alternative to the Whiteboard. Clips remain owned by their pattern;
 * this view never edits or resets saved whiteboard positions.
 */
export function ClipsList({
  doc,
  patternId,
  restoreClipId = null,
  onShowInPdf,
}: {
  doc: PdfDocument;
  patternId: number;
  restoreClipId?: number | null;
  onShowInPdf: (clip: Clip) => void;
}) {
  const clips = useClips(patternId);
  if (clips.isPending)
    return (
      <p role="status" className="text-muted">
        Loading clips…
      </p>
    );
  if (clips.isError) {
    return (
      <div role="alert" className="space-y-3">
        <p>We couldn’t load the clips. {errorMessage(clips.error)}</p>
        <Button
          variant="secondary"
          disabled={clips.isRefetching}
          onClick={() => void clips.refetch()}
        >
          {clips.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }
  if (clips.data.items.length === 0) {
    return (
      <section aria-labelledby="no-clips-heading" className="rounded-md bg-white p-6 shadow-sm">
        <h2 id="no-clips-heading" className="text-lg font-semibold">
          No clips yet
        </h2>
        <p className="mt-2">
          Switch to the file, press “Clip an area”, and drag over the part of a page you want to
          keep.
        </p>
      </section>
    );
  }
  return (
    <PatternClipList
      doc={doc}
      patternId={patternId}
      clips={clips.data.items}
      restoreClipId={restoreClipId}
      onShowInPdf={onShowInPdf}
    />
  );
}

function PatternClipList({
  doc,
  patternId,
  clips,
  restoreClipId,
  onShowInPdf,
}: {
  doc: PdfDocument;
  patternId: number;
  clips: Clip[];
  restoreClipId: number | null;
  onShowInPdf: (clip: Clip) => void;
}) {
  const { pages, failed } = usePages(
    doc,
    clips.map((clip) => clip.page_number),
  );
  const [selected, setSelected] = useState<number | null>(restoreClipId);
  const selectedButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (restoreClipId === null) return;
    selectedButton.current?.scrollIntoView({ block: "nearest" });
    selectedButton.current?.focus({ preventScroll: true });
  }, [restoreClipId]);
  return (
    <section aria-label="Pattern clip list" className="space-y-3">
      <p className="text-sm text-muted">
        {String(clips.length)} saved clips for this pattern. Select a clip to view its details.
      </p>
      <ul aria-label="Pattern clips" className="grid gap-3 md:grid-cols-2">
        {clips.map((clip) => {
          const name = clip.title ?? "Untitled clip";
          const page = pages.get(clip.page_number) ?? null;
          const printed = clipSize(clip, page ?? LETTER);
          const width = Math.min(printed.width, 180);
          const size = resizeTo(printed, width);
          const open = selected === clip.id;
          return (
            <li
              key={clip.id}
              className="min-w-0 rounded-xl border border-line bg-white p-3 shadow-sm"
            >
              <button
                ref={clip.id === restoreClipId ? selectedButton : undefined}
                type="button"
                aria-label={`${name}, page ${String(clip.page_number)}`}
                aria-expanded={open}
                aria-controls={`clip-details-${String(clip.id)}`}
                className="flex min-h-28 w-full items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-thread"
                onClick={() => {
                  setSelected(open ? null : clip.id);
                }}
              >
                <span className="max-w-[45%] shrink-0 overflow-hidden rounded border border-line">
                  <ClipPicture
                    clip={clip}
                    page={page}
                    pageFailed={failed.has(clip.page_number)}
                    size={size}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold break-words">{name}</span>
                  <span className="block text-sm text-muted">Page {String(clip.page_number)}</span>
                  <span className="block text-sm text-muted break-words">
                    {clip.tags.length ? clip.tags.join(", ") : "No tags"}
                  </span>
                </span>
              </button>
              {open && (
                <div
                  id={`clip-details-${String(clip.id)}`}
                  role="group"
                  aria-label={`Details for ${name}`}
                  className="mt-3 border-t border-line pt-3"
                >
                  <p className="text-sm">
                    Source: page {String(clip.page_number)} of this pattern.
                  </p>
                  <ClipDescriptionEditor key={clip.id} clip={clip} patternId={patternId} />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        onShowInPdf(clip);
                      }}
                    >
                      Show in file
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelected(null);
                      }}
                    >
                      Close details
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The pages the clips come from, keyed by page number, as each one loads. */
function usePages(doc: PdfDocument, pageNumbers: readonly number[]) {
  const [pages, setPages] = useState<ReadonlyMap<number, PdfPage>>(new Map());
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
  const wanted = [...new Set(pageNumbers)].sort((a, b) => a - b).join(",");

  useEffect(() => {
    let cancelled = false;
    for (const pageNumber of wanted.split(",").map(Number)) {
      doc.getPage(pageNumber).then(
        (page) => {
          if (!cancelled) setPages((loaded) => new Map(loaded).set(pageNumber, page));
        },
        () => {
          if (!cancelled) setFailed((broken) => new Set(broken).add(pageNumber));
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [doc, wanted]);

  return { pages, failed };
}

function Board({
  clips,
  total,
  whiteboard,
  doc,
  patternId,
  restoreClipId,
  onShowInPdf,
}: {
  clips: Clip[];
  total: number;
  whiteboard: Whiteboard;
  doc: PdfDocument;
  patternId: number;
  restoreClipId: number | null;
  onShowInPdf: (clip: Clip) => void;
}) {
  const move = useMoveClip(patternId, whiteboard.id);
  const remove = useRemoveFromBoard(patternId, whiteboard.id);
  const hintId = useId();
  const area = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLUListElement>(null);
  // Back from the PDF, the clip she looked at is open again, as she left it.
  const [selected, setSelected] = useState<number | null>(() =>
    clips.some((clip) => clip.id === restoreClipId) ? restoreClipId : null,
  );
  // The clip just sent back to the sidebar, whose "Add to board" button takes focus.
  const [returned, setReturned] = useState<number | null>(null);
  const { pages, failed } = usePages(
    doc,
    clips.map((clip) => clip.page_number),
  );

  // Printed size, then the width she chose if she resized it (same shape either way).
  const natural = new Map(
    clips.map((clip) => [clip.id, clipSize(clip, pages.get(clip.page_number) ?? LETTER)]),
  );
  const chosenWidth = new Map(whiteboard.items.map((item) => [item.clip_id, item.width]));
  const sizes = new Map(
    clips.map((clip) => {
      const printed = natural.get(clip.id) ?? LETTER;
      const width = chosenWidth.get(clip.id);
      return [clip.id, width == null ? printed : resizeTo(printed, width)];
    }),
  );
  // Only clips she has put on the board are drawn on it; the rest wait in the sidebar.
  const saved = new Map(whiteboard.items.map((item) => [item.clip_id, { x: item.x, y: item.y }]));
  const placed = clips.filter((clip) => saved.has(clip.id));
  // Items come least recently moved first, so later ones stack on top.
  const stacking = new Map(whiteboard.items.map((item, index) => [item.clip_id, index + 1]));
  const board = boardSize(
    placed.map((clip) => ({
      ...(saved.get(clip.id) ?? { x: 0, y: 0 }),
      ...(sizes.get(clip.id) ?? LETTER),
    })),
  );

  const putOnBoard = (clipId: number, spot: Spot) => {
    setReturned(null);
    move.mutate({ clipId, ...spot, width: null });
  };

  /** "Add to board": the next open spot, the same way the board packs clips into rows. */
  const addToBoard = (clipId: number) => {
    const fits = [...placed, ...clips.filter((clip) => clip.id === clipId)];
    const spot = layoutBoard(
      fits.map((clip) => ({ id: clip.id, ...(sizes.get(clip.id) ?? LETTER) })),
      saved,
    ).get(clipId);
    if (spot) putOnBoard(clipId, spot);
  };

  /** A clip dragged out of the sidebar lands where she let go, if that is over the board. */
  const dropOnBoard = ({ clipId, point, grab }: SidebarDrop) => {
    const view = area.current?.getBoundingClientRect();
    const origin = surface.current?.getBoundingClientRect();
    if (!view || !origin) return;
    const inside =
      point.x >= view.left &&
      point.x <= view.right &&
      point.y >= view.top &&
      point.y <= view.bottom;
    if (!inside) return;
    // It lands at printed size, held at the same place on the picture as in the sidebar.
    const size = natural.get(clipId) ?? LETTER;
    putOnBoard(clipId, {
      x: clampSpot(point.x - origin.left - grab.x * size.width),
      y: clampSpot(point.y - origin.top - grab.y * size.height),
    });
  };

  const failedChange = move.isError ? move.error : remove.isError ? remove.error : null;

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <ClipSidebar
        clips={clips}
        onBoard={new Set(saved.keys())}
        pages={pages}
        failed={failed}
        natural={natural}
        focusClip={returned}
        onDrop={dropOnBoard}
        onAdd={addToBoard}
      />
      <section aria-label="Clips" className="min-w-0 flex-1">
        <p id={hintId} className="mb-3 text-sm text-muted">
          Drag a clip to move it, drag its corner to resize it, or click it to rename, delete, or
          take it off the board. With a keyboard, Tab to a clip, use the arrow keys to move it (hold
          Shift to move further), + and − to resize it, and Enter for its options. Clips stay where
          and how you leave them.
        </p>
        {total > clips.length && (
          <p className="mb-3 text-sm text-muted">
            Showing the first {clips.length} of {total} clips.
          </p>
        )}
        {failedChange && (
          <div className="mb-3">
            <Alert>That change wasn’t saved. {errorMessage(failedChange)}</Alert>
          </div>
        )}
        {/* The board scrolls inside this box as it grows past the screen. */}
        <div ref={area} className="relative overflow-auto rounded-md bg-ink/5 ring-1 ring-ink/10">
          {placed.length === 0 && (
            <p className="pointer-events-none absolute inset-x-0 top-1/3 px-6 text-center text-muted">
              Your board is empty. Drag a clip here from Your clips, or press “Add to board”.
            </p>
          )}
          <ul
            ref={surface}
            aria-label="Whiteboard"
            className="relative"
            style={{ width: board.width, height: board.height }}
            onPointerDown={(event) => {
              // Pressing empty board space closes the open toolbar.
              if (event.target === event.currentTarget) setSelected(null);
            }}
          >
            {placed.map((clip) => (
              <BoardClip
                key={clip.id}
                clip={clip}
                page={pages.get(clip.page_number) ?? null}
                pageFailed={failed.has(clip.page_number)}
                patternId={patternId}
                spot={saved.get(clip.id) ?? { x: 0, y: 0 }}
                size={sizes.get(clip.id) ?? LETTER}
                natural={natural.get(clip.id) ?? LETTER}
                resized={chosenWidth.get(clip.id) != null}
                stacking={stacking.get(clip.id) ?? 0}
                hintId={hintId}
                selected={selected === clip.id}
                restored={restoreClipId === clip.id}
                onSelect={(on) => {
                  setSelected(on ? clip.id : null);
                }}
                onPlace={(spot, width, failed) => {
                  move.mutate({ clipId: clip.id, ...spot, width }, { onError: failed });
                }}
                onShowInPdf={() => {
                  onShowInPdf(clip);
                }}
                onRemove={() => {
                  setSelected(null);
                  setReturned(clip.id);
                  remove.mutate(clip.id);
                }}
              />
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

interface BoardClipProps {
  clip: Clip;
  page: PdfPage | null;
  pageFailed: boolean;
  patternId: number;
  /** Top-left corner on the board. */
  spot: Spot;
  /** How big the picture is drawn, in CSS pixels. */
  size: Size;
  /** Its printed size, which keeps its shape when resized. */
  natural: Size;
  /** True when she has chosen a size for it. */
  resized: boolean;
  /** Higher draws on top. */
  stacking: number;
  hintId: string;
  selected: boolean;
  /** The clip she came back to from the PDF: brought into view and focused. */
  restored: boolean;
  onSelect: (selected: boolean) => void;
  /**
   * Save where it sits and how wide it is (null: its printed size). `failed` runs if
   * the save is refused, once the old spot and size are back.
   */
  onPlace: (spot: Spot, width: number | null, failed?: () => void) => void;
  /** Take it off the board, back to the sidebar. */
  onRemove: () => void;
  onShowInPdf: () => void;
}

function BoardClip({
  clip,
  page,
  pageFailed,
  patternId,
  spot,
  size: savedSize,
  natural,
  resized,
  stacking,
  hintId,
  selected,
  restored,
  onSelect,
  onPlace,
  onRemove,
  onShowInPdf,
}: BoardClipProps) {
  // Where the pointer went down, while she is pressing on this clip.
  const grab = useRef<{ x: number; y: number } | null>(null);
  const [dragOffset, setDragOffset] = useState<Spot | null>(null);
  // How far the clip had been dragged when the pointer last moved with the button held.
  const lastOffset = useRef<Spot>({ x: 0, y: 0 });
  // Set when a press turned into a drag, so letting go doesn't also count as a click.
  const dragged = useRef(false);
  const clipButton = useRef<HTMLButtonElement>(null);
  // Where the pointer went down on the corner handle, and the size then, while resizing.
  const resizeGrab = useRef<{ x: number; y: number; size: Size } | null>(null);
  const [resizing, setResizing] = useState<Size | null>(null);
  // The size it had been pulled to when the pointer last moved with the button held.
  const lastSize = useRef<Size | null>(null);
  // After she lets go, the clip holds where and how big she left it until the board's
  // own data catches up, so it never flashes back for a frame. A hold only counts while
  // the saved spot or size is still the one it started from.
  const [heldSpot, setHeldSpot] = useState<{ from: Spot; to: Spot } | null>(null);
  const [heldSize, setHeldSize] = useState<{ from: Size; to: Size } | null>(null);
  if (heldSpot && !sameSpot(heldSpot.from, spot)) setHeldSpot(null);
  if (heldSize && !sameSize(heldSize.from, savedSize)) setHeldSize(null);
  const shownSpot = heldSpot?.to ?? spot;
  const size = resizing ?? heldSize?.to ?? savedSize;
  // A move keeps the size she chose; a clip she never resized stays at printed size.
  const keptWidth = resized ? savedSize.width : null;
  const onMove = (to: Spot) => {
    onPlace(to, keptWidth);
  };
  const onResize = (width: number) => {
    const next = resizeTo(natural, width);
    if (next.width === savedSize.width) return;
    setHeldSize({ from: savedSize, to: next });
    // A refused save puts the old size back, so the hold must end too.
    onPlace(spot, next.width, () => {
      setHeldSize(null);
    });
  };

  // As the board opens (`restored` holds while it is open): the board scrolls inside
  // its own box, and the page with it.
  useEffect(() => {
    if (!restored) return;
    clipButton.current?.scrollIntoView({ block: "center", inline: "center" });
    clipButton.current?.focus({ preventScroll: true });
  }, [restored]);

  // Each runs only mid-gesture: the browser also reports a lost capture after a
  // normal release, which must not undo the hold.
  function cancelDrag() {
    if (!grab.current) return;
    grab.current = null;
    setDragOffset(null);
  }

  function cancelResize() {
    if (!resizeGrab.current) return;
    resizeGrab.current = null;
    setResizing(null);
  }

  // Safari on a Mac sometimes never delivers the release to the clip. The next sign
  // that the button is up (a lost capture, or movement with no button held) ends the
  // gesture where the clip was last pulled to, as if she had let go there.
  function releaseMissed() {
    if (grab.current) finishDrag(lastOffset.current);
    if (resizeGrab.current) finishResize();
  }

  function finishResize() {
    const final = lastSize.current;
    resizeGrab.current = null;
    lastSize.current = null;
    setResizing(null);
    if (final) onResize(final.width);
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = grab.current;
    if (!start) return;
    finishDrag({ x: event.clientX - start.x, y: event.clientY - start.y });
  }

  function finishDrag({ x: dx, y: dy }: Spot) {
    grab.current = null;
    setDragOffset(null);
    dragged.current = Math.hypot(dx, dy) >= DRAG_THRESHOLD;
    if (!dragged.current) return;
    const to = { x: clampSpot(spot.x + dx), y: clampSpot(spot.y + dy) };
    if (sameSpot(to, spot)) return;
    setHeldSpot({ from: spot, to });
    onPlace(to, keptWidth, () => {
      setHeldSpot(null);
    });
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape" && selected) {
      event.preventDefault();
      onSelect(false);
      return;
    }
    const grow: Record<string, number> = {
      "+": RESIZE_KEY_FACTOR,
      "=": RESIZE_KEY_FACTOR,
      "-": 1 / RESIZE_KEY_FACTOR,
      "−": 1 / RESIZE_KEY_FACTOR,
      _: 1 / RESIZE_KEY_FACTOR,
    };
    const factor = grow[event.key];
    if (factor) {
      event.preventDefault();
      onResize(savedSize.width * factor);
      return;
    }
    const step = event.shiftKey ? BIG_KEY_STEP : KEY_STEP;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    onMove({ x: clampSpot(spot.x + delta[0]), y: clampSpot(spot.y + delta[1]) });
  }

  return (
    <li
      className="group absolute"
      style={{
        left: shownSpot.x + (dragOffset?.x ?? 0),
        top: shownSpot.y + (dragOffset?.y ?? 0),
        // A clip being dragged, resized or opened floats above the rest.
        zIndex: dragOffset || resizing || selected ? 10_000 : stacking,
      }}
    >
      <button
        ref={clipButton}
        type="button"
        aria-label={clipLabel(clip)}
        aria-expanded={selected}
        aria-describedby={hintId}
        // The name shows when the pointer rests on the clip.
        title={clipLabel(clip)}
        className={`block touch-none rounded-sm bg-white select-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-thread ${
          selected ? "ring-4 ring-thread" : "ring-1 ring-ink/15"
        } ${dragOffset ? "cursor-grabbing shadow-xl" : "cursor-grab shadow-md"}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          grab.current = { x: event.clientX, y: event.clientY };
          dragged.current = false;
          lastOffset.current = { x: 0, y: 0 };
          setDragOffset({ x: 0, y: 0 });
        }}
        onPointerMove={(event) => {
          const start = grab.current;
          if (!start) return;
          // The button is up but we never heard it let go.
          if (!isPressed(event)) {
            releaseMissed();
            return;
          }
          lastOffset.current = { x: event.clientX - start.x, y: event.clientY - start.y };
          setDragOffset(lastOffset.current);
        }}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={releaseMissed}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          onSelect(!selected);
        }}
        onKeyDown={onKey}
      >
        <ClipPicture clip={clip} page={page} pageFailed={pageFailed} size={size} />
      </button>
      {/* Pointer-only: the + and − keys on the clip do the same for the keyboard. */}
      <span
        aria-hidden="true"
        title="Drag to resize"
        className={`absolute -right-3 -bottom-3 size-7 cursor-nwse-resize touch-none rounded-full bg-thread ring-4 ring-white ${
          selected || resizing ? "block" : "hidden group-hover:block"
        }`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          resizeGrab.current = { x: event.clientX, y: event.clientY, size: savedSize };
          lastSize.current = savedSize;
          setResizing(savedSize);
        }}
        onPointerMove={(event) => {
          const start = resizeGrab.current;
          if (!start) return;
          if (!isPressed(event)) {
            releaseMissed();
            return;
          }
          // Follow whichever edge she pulled further; the clip keeps its shape.
          const scale = Math.max(
            (start.size.width + event.clientX - start.x) / start.size.width,
            (start.size.height + event.clientY - start.y) / start.size.height,
          );
          lastSize.current = resizeTo(natural, start.size.width * scale);
          setResizing(lastSize.current);
        }}
        onPointerUp={() => {
          if (resizeGrab.current) finishResize();
        }}
        onPointerCancel={cancelResize}
        onLostPointerCapture={releaseMissed}
      />
      {selected && (
        <ClipToolbar
          clip={clip}
          patternId={patternId}
          below={spot.y < TOOLBAR_ROOM}
          onShowInPdf={onShowInPdf}
          onResetSize={
            resized
              ? () => {
                  onPlace(spot, null);
                  // The Reset button goes away, so focus goes back to the clip.
                  clipButton.current?.focus();
                }
              : undefined
          }
          onRemove={onRemove}
          onClose={() => {
            onSelect(false);
            clipButton.current?.focus();
          }}
        />
      )}
    </li>
  );
}

/** The open clip's name, page, and buttons, floating just above (or below) it. */
function ClipToolbar({
  clip,
  patternId,
  below,
  onShowInPdf,
  onResetSize,
  onRemove,
  onClose,
}: {
  clip: Clip;
  patternId: number;
  below: boolean;
  onShowInPdf: () => void;
  /** Put a resized clip back to its printed size; absent when it already is. */
  onResetSize?: () => void;
  /** Take it off the board, back to the sidebar. The clip is kept. */
  onRemove: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"view" | "rename" | "delete" | "tags">("view");
  const renameButton = useRef<HTMLButtonElement>(null);
  const tagsButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  // The button to put focus back on once the toolbar's buttons are showing again.
  const returnFocus = useRef<RefObject<HTMLButtonElement | null>>(null);
  const deleteClip = useDeleteClip(patternId);
  const name = clipName(clip);

  useEffect(() => {
    if (mode !== "view") return;
    returnFocus.current?.current?.focus();
    returnFocus.current = null;
  }, [mode]);

  function backToView(focus: RefObject<HTMLButtonElement | null>) {
    setMode("view");
    returnFocus.current = focus;
    deleteClip.reset();
  }

  return (
    <div
      role="group"
      aria-label={`Options for ${name}`}
      className={`absolute left-0 w-80 rounded-md bg-white p-3 shadow-xl ring-1 ring-ink/10 ${
        below ? "top-full mt-3" : "bottom-full mb-3"
      }`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && mode === "view") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <h3 className="font-semibold break-words">{name}</h3>
      <p className="text-sm text-muted">Page {clip.page_number}</p>
      <p className="text-sm">Clip tags: {clip.tags.length ? clip.tags.join(", ") : "None"}</p>
      {mode === "tags" && (
        <ClipTagsEditor
          clip={clip}
          onDone={() => {
            backToView(tagsButton);
          }}
        />
      )}
      {mode === "view" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {/* First, so it is one Tab from the clip (backlog item 8). */}
          <Button
            className="text-sm"
            aria-label={`Show in file, ${clipLabel(clip)}`}
            onClick={onShowInPdf}
          >
            Show in file
          </Button>
          <Button
            ref={tagsButton}
            variant="secondary"
            className="text-sm"
            onClick={() => {
              setMode("tags");
            }}
          >
            Edit tags
          </Button>
          <Button
            ref={renameButton}
            variant="secondary"
            className="text-sm"
            onClick={() => {
              setMode("rename");
            }}
          >
            Rename
          </Button>
          <Button
            ref={deleteButton}
            variant="secondary"
            className="text-sm"
            onClick={() => {
              setMode("delete");
            }}
          >
            Delete
          </Button>
          {onResetSize && (
            <Button variant="secondary" className="text-sm" onClick={onResetSize}>
              Reset size
            </Button>
          )}
          <Button variant="secondary" className="text-sm" onClick={onRemove}>
            Remove from board
          </Button>
          <Button variant="secondary" className="ml-auto text-sm" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
      {mode === "rename" && (
        <RenameForm
          clip={clip}
          patternId={patternId}
          onDone={() => {
            backToView(renameButton);
          }}
        />
      )}
      {mode === "delete" && (
        <div role="group" aria-label={`Delete ${name}?`} className="mt-3 space-y-2">
          <p>Delete this clip? The file and your other clips stay as they are.</p>
          {deleteClip.isError && (
            <Alert>The clip wasn’t deleted. {errorMessage(deleteClip.error)}</Alert>
          )}
          <div className="flex gap-2">
            <Button
              disabled={deleteClip.isPending}
              onClick={() => {
                deleteClip.mutate(clip.id);
              }}
            >
              {deleteClip.isPending ? "Deleting…" : "Delete clip"}
            </Button>
            <Button
              variant="secondary"
              // Focus the safe choice first.
              autoFocus
              onClick={() => {
                backToView(deleteButton);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
      {/* Keep Show in file as the first Tab stop from a selected clip. */}
      <ClipDescriptionEditor key={clip.id} clip={clip} patternId={patternId} />
    </div>
  );
}

function RenameForm({
  clip,
  patternId,
  onDone,
}: {
  clip: Clip;
  patternId: number;
  onDone: () => void;
}) {
  const rename = useRenameClip(patternId);
  const [title, setTitle] = useState(clip.title ?? "");
  const [error, setError] = useState<string | undefined>();

  return (
    <form
      noValidate
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = validateClipTitle(title);
        setError(problem);
        if (problem) return;
        rename.mutate({ clipId: clip.id, title: title.trim() }, { onSuccess: onDone });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Escape leaves the form, not the whole toolbar.
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }
      }}
    >
      {rename.isError && <Alert>The clip wasn’t renamed. {errorMessage(rename.error)}</Alert>}
      <TextField
        label="Clip title"
        hint="Leave it blank to make it untitled."
        autoComplete="off"
        // Opening the form is asking to type, so the title box takes focus.
        autoFocus
        value={title}
        error={error}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={rename.isPending}>
          {rename.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
