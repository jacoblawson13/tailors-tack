import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

// Apple's touch-target guideline: the thumb is never shorter than this.
const MIN_THUMB_PX = 44;
// How far one arrow-key press scrolls, in pixels.
const ARROW_STEP_PX = 40;

interface Metrics {
  /** How far down the window is scrolled, in pixels. */
  scrollY: number;
  /** How far it can scroll. */
  scrollMax: number;
  /** The window's height. */
  viewport: number;
}

function readMetrics(): Metrics {
  const root = document.documentElement;
  return {
    scrollY: window.scrollY,
    scrollMax: Math.max(root.scrollHeight - window.innerHeight, 0),
    viewport: window.innerHeight,
  };
}

/** Where the thumb sits and how far it can move, for a bar of this height. */
function thumbFor({ scrollY, scrollMax, viewport }: Metrics, trackHeight: number) {
  const total = scrollMax + viewport;
  const height =
    total > 0 ? Math.min(Math.max((viewport / total) * trackHeight, MIN_THUMB_PX), trackHeight) : 0;
  const travel = Math.max(trackHeight - height, 0);
  const top = scrollMax > 0 ? (scrollY / scrollMax) * travel : 0;
  return { height, travel, top };
}

interface Drag {
  pointerId: number;
  startY: number;
  startTop: number;
  // Fixed when the drag starts. On a phone, Safari's toolbar shrinks and grows as the
  // page scrolls, changing the window's height; measuring afresh on every move would
  // make the thumb jump under the finger.
  travel: number;
  scrollMax: number;
}

interface SideScrollBarProps {
  /** The id of the pages it scrolls. */
  controls: string;
  /** The page she is on, shown beside the thumb while she drags it. */
  currentPage: number;
  pageCount: number;
}

/**
 * A scroll bar of our own along the right edge, shown in draw mode. There, a finger
 * on a page draws instead of scrolling, and Safari on the iPad does not let anyone
 * drag its own scroll bar, so this is how she moves through the pattern.
 *
 * She grabs the thumb and it follows her finger: the top of the bar is the top of the
 * pattern, the bottom is the bottom. A short bar covers a long pattern, so while she
 * drags, a label beside the thumb says which page she is on. A tap on the bar itself
 * does nothing. The keyboard works too.
 */
export function SideScrollBar({ controls, currentPage, pageCount }: SideScrollBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Metrics>(readMetrics);
  const [trackHeight, setTrackHeight] = useState(0);
  const drag = useRef<Drag | null>(null);
  // Where the thumb is while it is held: under her finger, not where the scroll ended up.
  const [heldTop, setHeldTop] = useState<number | null>(null);

  useEffect(() => {
    const update = () => {
      setMetrics(readMetrics());
      setTrackHeight(trackRef.current?.clientHeight ?? 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    // Pages drawing in and zoom changes alter the pattern's height without a scroll.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, []);

  // Safari on the iPhone and iPad does not always honour `touch-none` on a fixed
  // element: it can start its own scroll of the page as the finger moves, which then
  // fights the scroll the thumb asks for and bounces the pattern up and down. Cancelling
  // the touch's default action stops Safari's scroll (and its long-press menu) while
  // leaving the pointer events the thumb listens to. React's own touch listeners are
  // passive and cannot cancel, so these are added directly.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const block = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    track.addEventListener("touchstart", block, { passive: false });
    track.addEventListener("touchmove", block, { passive: false });
    return () => {
      track.removeEventListener("touchstart", block);
      track.removeEventListener("touchmove", block);
    };
  }, []);

  const { scrollMax, viewport } = metrics;
  const thumb = thumbFor(metrics, trackHeight);
  const thumbTop = heldTop ?? thumb.top;
  const percent = scrollMax > 0 ? Math.round((metrics.scrollY / scrollMax) * 100) : 0;
  const pageLabel = `Page ${String(currentPage)} of ${String(pageCount)}`;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowUp: -ARROW_STEP_PX,
      ArrowDown: ARROW_STEP_PX,
      PageUp: -viewport,
      PageDown: viewport,
    };
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      window.scrollTo({ top: event.key === "Home" ? 0 : scrollMax });
      return;
    }
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    window.scrollBy({ top: move });
  }

  function onThumbDown(event: PointerEvent<HTMLDivElement>) {
    if (drag.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTop: thumb.top,
      travel: thumb.travel,
      scrollMax,
    };
    setHeldTop(thumb.top);
  }

  function onThumbMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId || current.travel === 0) return;
    // The thumb stays under her finger, within the bar.
    const top = Math.min(
      Math.max(current.startTop + event.clientY - current.startY, 0),
      current.travel,
    );
    setHeldTop(top);
    window.scrollTo({ top: (top / current.travel) * current.scrollMax });
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setHeldTop(null);
  }

  return (
    <div
      ref={trackRef}
      role="scrollbar"
      aria-label="Scroll the pattern"
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={pageLabel}
      tabIndex={0}
      // Along the right edge, from just below the app header to the bottom of the window,
      // layered over the PDF toolbar. Starting below the toolbar left it hidden behind
      // the toolbar until the page scrolled, and on a phone, where the toolbar wraps
      // onto many rows, it left a bar only a few finger-widths long for the whole
      // pattern, so the smallest move skipped pages.
      className="fixed right-0 bottom-0 z-50 w-11 touch-none border-l border-ink/20 bg-paper/90 select-none [-webkit-touch-callout:none] focus-visible:outline-4 focus-visible:outline-thread"
      style={{ top: "var(--app-header-height)" }}
      onKeyDown={onKeyDown}
    >
      <div
        aria-hidden="true"
        className={`absolute inset-x-1 cursor-grab rounded-full active:cursor-grabbing ${
          heldTop === null ? "bg-ink/40" : "bg-ink/70"
        }`}
        style={{ top: thumbTop, height: thumb.height }}
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={release}
        onPointerCancel={release}
      >
        {heldTop !== null && (
          // To the left of the thumb, so her finger does not cover it.
          <span className="pointer-events-none absolute top-1/2 right-full mr-3 -translate-y-1/2 rounded-md bg-ink px-3 py-1.5 text-sm whitespace-nowrap text-paper shadow">
            {pageLabel}
          </span>
        )}
      </div>
    </div>
  );
}
