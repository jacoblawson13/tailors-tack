import { useEffect, useRef, useState, type PointerEvent } from "react";

import type { Clip } from "../api/client";
import type { Size, Spot } from "../lib/boardLayout";
import type { PdfPage } from "../lib/pdf";
import { Button } from "./Button";
import { ClipPicture } from "./ClipPicture";
import { TextField } from "./TextField";

// Sidebar pictures fit in this box, keeping each clip's shape.
const THUMB_WIDTH = 192;
const THUMB_HEIGHT = 144;
// A press that moves less than this is a click, not a drag.
const DRAG_THRESHOLD = 4;

/** True while the main button is held (or a finger or pen is down). */
const isPressed = (event: PointerEvent) => (event.buttons & 1) === 1;

/** A clip's printed size shrunk to fit the sidebar. Small clips are never blown up. */
export function thumbSize(natural: Size): Size {
  const scale = Math.min(THUMB_WIDTH / natural.width, THUMB_HEIGHT / natural.height, 1);
  return { width: Math.round(natural.width * scale), height: Math.round(natural.height * scale) };
}

/** Where she let go of a clip dragged out of the sidebar. */
export interface SidebarDrop {
  clipId: number;
  /** The pointer, in screen pixels. */
  point: Spot;
  /** Where on the picture she held it, as fractions of its width and height. */
  grab: Spot;
}

/** Search a clip's title and tags, ignoring case. */
function matches(clip: Clip, search: string): boolean {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return true;
  return [clip.title ?? "Untitled clip", ...clip.tags].some((text) =>
    text.toLowerCase().includes(wanted),
  );
}

/**
 * The pattern's saved clips, beside its whiteboard. New clips wait here until she
 * drags one onto the board or presses "Add to board". Clips already on the board
 * stay listed, marked "On board", since a clip goes on the board only once.
 */
export function ClipSidebar({
  clips,
  onBoard,
  pages,
  failed,
  natural,
  focusClip,
  onDrop,
  onAdd,
}: {
  clips: Clip[];
  onBoard: ReadonlySet<number>;
  pages: ReadonlyMap<number, PdfPage>;
  failed: ReadonlySet<number>;
  natural: ReadonlyMap<number, Size>;
  /** A clip just taken off the board, whose "Add to board" button takes focus. */
  focusClip: number | null;
  onDrop: (drop: SidebarDrop) => void;
  onAdd: (clipId: number) => void;
}) {
  const [search, setSearch] = useState("");
  // Small screens hide the list behind a button so the board keeps its room.
  const [open, setOpen] = useState(false);
  const shown = clips.filter((clip) => matches(clip, search));
  const waiting = clips.length - onBoard.size;

  return (
    <section aria-labelledby="your-clips-heading" className="md:w-56 md:shrink-0">
      <div className="flex items-center justify-between gap-2">
        <h2 id="your-clips-heading" className="font-display text-lg font-semibold">
          Your clips
        </h2>
        <Button
          variant="secondary"
          className="text-sm md:hidden"
          aria-expanded={open}
          aria-controls="your-clips-list"
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? "Hide clips" : "Show clips"}
        </Button>
      </div>
      <div
        id="your-clips-list"
        className={`${open ? "block" : "hidden"} mt-2 md:sticky md:top-4 md:block md:max-h-[80vh] md:overflow-y-auto md:pr-1`}
      >
        <p className="text-sm text-muted">
          {waiting === 0
            ? "Every clip is on the board."
            : `${String(waiting)} not on the board yet. Drag one onto the board, or press “Add to board”.`}
        </p>
        <TextField
          label="Find a clip"
          hint="Searches titles and clip tags."
          type="search"
          autoComplete="off"
          className="mt-3"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
        {shown.length === 0 ? (
          <p className="mt-3 text-sm">No clips match “{search.trim()}”.</p>
        ) : (
          <ul aria-label="Saved clips" className="mt-3 space-y-3">
            {shown.map((clip) => (
              <SidebarClip
                key={clip.id}
                clip={clip}
                placed={onBoard.has(clip.id)}
                page={pages.get(clip.page_number) ?? null}
                pageFailed={failed.has(clip.page_number)}
                natural={natural.get(clip.id)}
                focusAdd={focusClip === clip.id}
                onDrop={onDrop}
                onAdd={() => {
                  onAdd(clip.id);
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function SidebarClip({
  clip,
  placed,
  page,
  pageFailed,
  natural,
  focusAdd,
  onDrop,
  onAdd,
}: {
  clip: Clip;
  placed: boolean;
  page: PdfPage | null;
  pageFailed: boolean;
  natural: Size | undefined;
  focusAdd: boolean;
  onDrop: (drop: SidebarDrop) => void;
  onAdd: () => void;
}) {
  const name = clip.title ?? "Untitled clip";
  const size = thumbSize(natural ?? { width: THUMB_WIDTH, height: THUMB_HEIGHT });
  // Where the pointer went down and where on the picture, while she presses on it.
  const grab = useRef<{ start: Spot; offset: Spot } | null>(null);
  const last = useRef<Spot>({ x: 0, y: 0 });
  // Where the floating copy is drawn while she drags, in screen pixels.
  const [ghost, setGhost] = useState<Spot | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The button shows once the board has let go of the clip, maybe a render later.
    if (focusAdd && !placed) addButton.current?.focus();
  }, [focusAdd, placed]);

  function finish(point: Spot) {
    const held = grab.current;
    grab.current = null;
    setGhost(null);
    if (!held) return;
    if (Math.hypot(point.x - held.start.x, point.y - held.start.y) < DRAG_THRESHOLD) return;
    onDrop({
      clipId: clip.id,
      point,
      grab: { x: held.offset.x / size.width, y: held.offset.y / size.height },
    });
  }

  return (
    <li className="rounded-card bg-surface p-2 shadow-card ring-1 ring-line">
      <div
        // Pointer-only: "Add to board" does the same for the keyboard.
        aria-hidden="true"
        title={placed ? `${name} is on the board` : `Drag ${name} onto the board`}
        // Up-and-down swipes still scroll the list on a touch screen; sideways ones drag.
        className={`rounded-sm bg-white ring-1 ring-ink/10 select-none ${
          placed ? "opacity-60" : "cursor-grab touch-pan-y"
        }`}
        style={{ width: size.width, height: size.height }}
        onPointerDown={(event) => {
          if (placed || event.button !== 0) return;
          // A drag must not also select the text around it.
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          const box = event.currentTarget.getBoundingClientRect();
          const start = { x: event.clientX, y: event.clientY };
          grab.current = { start, offset: { x: start.x - box.left, y: start.y - box.top } };
          last.current = start;
        }}
        onPointerMove={(event) => {
          const held = grab.current;
          if (!held) return;
          // Safari can miss the release: the button is up, so she let go where it last was.
          if (!isPressed(event)) {
            finish(last.current);
            return;
          }
          last.current = { x: event.clientX, y: event.clientY };
          if (
            ghost ||
            Math.hypot(event.clientX - held.start.x, event.clientY - held.start.y) >= DRAG_THRESHOLD
          ) {
            setGhost({ x: event.clientX - held.offset.x, y: event.clientY - held.offset.y });
          }
        }}
        onPointerUp={(event) => {
          finish({ x: event.clientX, y: event.clientY });
        }}
        onPointerCancel={() => {
          grab.current = null;
          setGhost(null);
        }}
        onLostPointerCapture={() => {
          if (grab.current) finish(last.current);
        }}
      >
        <ClipPicture clip={clip} page={page} pageFailed={pageFailed} size={size} />
      </div>
      {ghost && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 rounded-sm bg-white shadow-xl ring-2 ring-thread"
          style={{ left: ghost.x, top: ghost.y }}
        >
          <ClipPicture clip={clip} page={page} pageFailed={false} size={size} />
        </div>
      )}
      <p className="mt-2 font-semibold break-words">{name}</p>
      <p className="text-sm text-muted">Page {clip.page_number}</p>
      {placed ? (
        <p className="mt-1 inline-block rounded-full bg-wash px-2 py-0.5 text-sm font-semibold text-ink">
          ✓ On board
        </p>
      ) : (
        <Button
          ref={addButton}
          variant="secondary"
          className="mt-2 w-full text-sm"
          aria-label={`Add ${name} to board`}
          onClick={onAdd}
        >
          Add to board
        </Button>
      )}
    </li>
  );
}
