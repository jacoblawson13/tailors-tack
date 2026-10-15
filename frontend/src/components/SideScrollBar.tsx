import { useEffect, useRef, useState, type KeyboardEvent } from "react";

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

/**
 * A scroll bar of our own along the right edge, shown in draw mode. There, a finger
 * on a page draws instead of scrolling, and Safari on the iPad does not let anyone
 * drag its own scroll bar, so this is how she moves through the pattern. Drag the
 * thumb, tap above or below it to move a screen at a time, or use the keyboard.
 */
export function SideScrollBar({ controls }: { controls: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Metrics>(readMetrics);
  const [trackHeight, setTrackHeight] = useState(0);
  const drag = useRef<{ pointerId: number; startY: number; startScroll: number } | null>(null);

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

  const { scrollY, scrollMax, viewport } = metrics;
  const total = scrollMax + viewport;
  const thumbHeight =
    total > 0 ? Math.min(Math.max((viewport / total) * trackHeight, MIN_THUMB_PX), trackHeight) : 0;
  const travel = Math.max(trackHeight - thumbHeight, 0);
  const thumbTop = scrollMax > 0 ? (scrollY / scrollMax) * travel : 0;
  const percent = scrollMax > 0 ? Math.round((scrollY / scrollMax) * 100) : 0;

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
      tabIndex={0}
      // Below the header and the PDF toolbar, along the right edge of the window.
      className="fixed right-0 bottom-0 z-30 w-11 touch-none border-l border-ink/20 bg-paper/90 focus-visible:outline-4 focus-visible:outline-thread"
      style={{ top: "calc(var(--app-header-height) + var(--pdf-toolbar-height))" }}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        // A tap on the track, above or below the thumb, moves a screen at a time.
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const tapY = event.clientY - bounds.top;
        window.scrollBy({ top: tapY < thumbTop ? -viewport : viewport });
      }}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-1 cursor-grab rounded-full bg-ink/40 active:cursor-grabbing"
        style={{ top: thumbTop, height: thumbHeight }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            startScroll: scrollY,
          };
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (current?.pointerId !== event.pointerId || travel === 0) return;
          // Moving the thumb its whole travel scrolls the whole pattern.
          const moved = ((event.clientY - current.startY) / travel) * scrollMax;
          window.scrollTo({ top: current.startScroll + moved });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      />
    </div>
  );
}
