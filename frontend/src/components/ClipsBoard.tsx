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
import { useClips, useDeleteClip, useMoveClip, useRenameClip, useWhiteboard } from "../api/queries";
import { boardSize, CARD_WIDTH, layoutBoard, type Spot } from "../lib/boardLayout";
import type { PdfDocument, PdfPage } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { validateClipTitle } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { TextField } from "./TextField";

// Draw a thumbnail once it is within one screen of being visible.
const NEAR_SCREEN = "100% 0px";
// Until its page has loaded, guess a US Letter page for the thumbnail's shape.
const LETTER = { width: 612, height: 792 };
// How far one arrow-key press moves a clip on the board, in CSS pixels; Shift moves further.
const KEY_STEP = 16;
const BIG_KEY_STEP = 64;
// The API's limit for a spot on the board.
const MAX_SPOT = 100_000;
// A press that moves less than this is a click, not a drag.
const DRAG_THRESHOLD = 4;

const clampSpot = (value: number) => Math.min(Math.max(Math.round(value), 0), MAX_SPOT);

/**
 * The pattern's whiteboard (AT-3.5, AT-3.6): its clips as thumbnails she can drag
 * anywhere. Where she leaves a clip is saved.
 */
export function ClipsBoard({ doc, patternId }: { doc: PdfDocument; patternId: number }) {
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
          Switch to the PDF, press “Clip an area”, and drag over the part of a page you want to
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
    />
  );
}

function Board({
  clips,
  total,
  whiteboard,
  doc,
  patternId,
}: {
  clips: Clip[];
  total: number;
  whiteboard: Whiteboard;
  doc: PdfDocument;
  patternId: number;
}) {
  const move = useMoveClip(patternId, whiteboard.id);
  const hintId = useId();

  const saved = new Map(whiteboard.items.map((item) => [item.clip_id, { x: item.x, y: item.y }]));
  const spots = layoutBoard(
    clips.map((clip) => clip.id),
    saved,
  );
  // Items come least recently moved first, so later ones stack on top.
  const stacking = new Map(whiteboard.items.map((item, index) => [item.clip_id, index + 1]));
  const size = boardSize(spots.values());

  return (
    <section aria-label="Clips">
      <p id={hintId} className="mb-3 text-sm text-muted">
        Drag a clip by its picture to move it. With a keyboard, Tab to a clip’s Move button and use
        the arrow keys (hold Shift to move further). Clips stay where you leave them.
      </p>
      {total > clips.length && (
        <p className="mb-3 text-sm text-muted">
          Showing the first {clips.length} of {total} clips.
        </p>
      )}
      {move.isError && (
        <div className="mb-3">
          <Alert>That move wasn’t saved. {errorMessage(move.error)}</Alert>
        </div>
      )}
      {/* The board scrolls inside this box as it grows past the screen. */}
      <div className="overflow-auto rounded-md bg-ink/5 ring-1 ring-ink/10">
        <ul className="relative" style={{ width: size.width, height: size.height }}>
          {clips.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              doc={doc}
              patternId={patternId}
              spot={spots.get(clip.id) ?? { x: 0, y: 0 }}
              stacking={stacking.get(clip.id) ?? 0}
              hintId={hintId}
              onMove={(spot) => {
                move.mutate({ clipId: clip.id, ...spot });
              }}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

const clipName = (clip: Clip) =>
  clip.title ?? `untitled clip from page ${String(clip.page_number)}`;

interface ClipCardProps {
  clip: Clip;
  doc: PdfDocument;
  patternId: number;
  /** Top-left corner on the board. */
  spot: Spot;
  /** Higher draws on top. */
  stacking: number;
  hintId: string;
  onMove: (spot: Spot) => void;
}

function ClipCard({ clip, doc, patternId, spot, stacking, hintId, onMove }: ClipCardProps) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  // Where the pointer went down, while she is dragging this clip.
  const grab = useRef<{ x: number; y: number } | null>(null);
  const [dragOffset, setDragOffset] = useState<Spot | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  // The button to put focus back on once the card's buttons are showing again.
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

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const start = grab.current;
    grab.current = null;
    setDragOffset(null);
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    onMove({ x: clampSpot(spot.x + dx), y: clampSpot(spot.y + dy) });
  }

  function onMoveKey(event: KeyboardEvent<HTMLButtonElement>) {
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

  const busy = mode !== "view" || dragOffset !== null;
  return (
    <li
      className={`absolute flex flex-col rounded-md bg-white p-3 ring-1 ring-ink/10 ${
        dragOffset ? "shadow-xl" : "shadow-sm"
      }`}
      style={{
        left: spot.x + (dragOffset?.x ?? 0),
        top: spot.y + (dragOffset?.y ?? 0),
        width: CARD_WIDTH,
        // A clip being dragged or edited floats above the rest.
        zIndex: busy ? 10_000 : stacking,
      }}
    >
      {/* Dragging the picture or title moves the clip; elsewhere, a finger scrolls. */}
      <div
        className={`touch-none select-none ${dragOffset ? "cursor-grabbing" : "cursor-grab"}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          grab.current = { x: event.clientX, y: event.clientY };
          setDragOffset({ x: 0, y: 0 });
        }}
        onPointerMove={(event) => {
          const start = grab.current;
          if (start) setDragOffset({ x: event.clientX - start.x, y: event.clientY - start.y });
        }}
        onPointerUp={endDrag}
        onPointerCancel={() => {
          grab.current = null;
          setDragOffset(null);
        }}
      >
        <ClipThumbnail clip={clip} doc={doc} />
        {mode !== "rename" && (
          <>
            <h3 className="mt-3 line-clamp-2 font-semibold break-words">
              {clip.title ?? "Untitled clip"}
            </h3>
            <p className="text-sm text-muted">Page {clip.page_number}</p>
          </>
        )}
      </div>
      {mode === "rename" && (
        <RenameForm
          clip={clip}
          patternId={patternId}
          onDone={() => {
            backToView(renameButton);
          }}
        />
      )}
      {mode === "view" && (
        // Three equal buttons fill the card's width.
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <Button
            variant="secondary"
            className="px-1 text-sm"
            aria-label={`Move ${name}`}
            aria-describedby={hintId}
            onKeyDown={onMoveKey}
          >
            <span aria-hidden="true">✥&nbsp;</span>Move
          </Button>
          <Button
            ref={renameButton}
            variant="secondary"
            className="px-1 text-sm"
            aria-label={`Rename ${name}`}
            onClick={() => {
              setMode("rename");
            }}
          >
            Rename
          </Button>
          <Button
            ref={deleteButton}
            variant="secondary"
            className="px-1 text-sm"
            aria-label={`Delete ${name}`}
            onClick={() => {
              setMode("delete");
            }}
          >
            Delete
          </Button>
        </div>
      )}
      {mode === "delete" && (
        <div role="group" aria-label={`Delete ${name}?`} className="mt-3 space-y-2">
          <p>Delete this clip? The PDF and your other clips stay as they are.</p>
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
    </li>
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
          event.preventDefault();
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

/** The clipped area, drawn from the PDF each time: only the box is stored. */
function ClipThumbnail({ clip, doc }: { clip: Clip; doc: PdfDocument }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const near = useInView(canvasRef, NEAR_SCREEN);
  const [page, setPage] = useState<PdfPage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!near || page) return;
    let cancelled = false;
    doc.getPage(clip.page_number).then(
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
  }, [near, page, doc, clip.page_number]);

  const { x, y, width, height } = clip;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!near || !page || !canvas) return;
    const task = page.render(canvas, canvas.clientWidth, { x, y, width, height });
    task.promise.catch(() => {
      setFailed(true);
    });
    return () => {
      task.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page, x, y, width, height]);

  const shape = page ?? LETTER;
  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={0}
        height={0}
        role="img"
        aria-label={`Clip of page ${String(clip.page_number)}`}
        className="block max-h-48 w-full rounded-sm bg-white object-contain ring-1 ring-ink/10"
        style={{
          aspectRatio: `${String(shape.width * width)} / ${String(shape.height * height)}`,
        }}
      />
      {failed && (
        <p role="alert" className="absolute inset-x-2 top-2 rounded-md bg-white p-2 text-sm shadow">
          This clip couldn’t be shown.
        </p>
      )}
    </div>
  );
}
