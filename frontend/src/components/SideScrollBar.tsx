import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

// Apple's touch-target guideline: the thumb is never shorter than this.
const MIN_THUMB_PX = 44;
// How far one arrow-key press scrolls, in pixels.
const ARROW_STEP_PX = 40;
// A finger that moves less than this between down and up tapped rather than dragged.
const TAP_SLOP_PX = 8;
// A flick keeps the pattern gliding after the finger lifts, slowing by this much each
// 16 ms frame (close to how Safari's own scrolling slows down).
const GLIDE_FRICTION = 0.95;
// Below this speed, in pixels per millisecond, the glide stops.
const GLIDE_MIN_SPEED = 0.02;
// The flick's speed is measured over the finger's last this-many milliseconds.
const FLICK_WINDOW_MS = 100;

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

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface Drag {
  pointerId: number;
  startY: number;
  startScroll: number;
  moved: boolean;
  /** Recent finger positions, to measure a flick's speed. */
  samples: { y: number; t: number }[];
}

/**
 * A scroll strip of our own along the right edge, shown in draw mode. There, a finger
 * on a page draws instead of scrolling, and Safari on the iPad does not let anyone
 * drag its own scroll bar, so this is how she moves through the pattern.
 *
 * Dragging anywhere on the strip moves the pattern with her finger, one for one, just
 * as a finger on the page does when draw mode is off, and a flick keeps it gliding.
 * The thumb only shows where she is. Tapping above or below it moves a screen at a
 * time, and the keyboard works too.
 */
export function SideScrollBar({ controls }: { controls: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<Metrics>(readMetrics);
  const [trackHeight, setTrackHeight] = useState(0);
  const drag = useRef<Drag | null>(null);
  const glide = useRef<number | null>(null);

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
      if (glide.current !== null) cancelAnimationFrame(glide.current);
    };
  }, []);

  function stopGlide() {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
  }

  /** Keep the pattern moving after a flick, slowing to a stop. */
  function startGlide(speed: number) {
    let velocity = speed;
    // Timed by the frames' own clock: a frame's time can be a little earlier than
    // performance.now() when it was asked for.
    let last: number | null = null;
    const step = (now: number) => {
      const elapsed = last === null ? 16 : Math.max(now - last, 0);
      last = now;
      window.scrollBy({ top: velocity * elapsed });
      velocity *= GLIDE_FRICTION ** (elapsed / 16);
      const { scrollY, scrollMax } = readMetrics();
      const atEnd = (velocity < 0 && scrollY <= 0) || (velocity > 0 && scrollY >= scrollMax);
      glide.current =
        Math.abs(velocity) < GLIDE_MIN_SPEED || atEnd ? null : requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  }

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

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (drag.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    stopGlide();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      // Read now, not from the last render: a glide may have just moved it.
      startScroll: window.scrollY,
      moved: false,
      samples: [{ y: event.clientY, t: event.timeStamp }],
    };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dy) < TAP_SLOP_PX) return;
    current.moved = true;
    current.samples = [
      ...current.samples.filter((s) => event.timeStamp - s.t <= FLICK_WINDOW_MS),
      { y: event.clientY, t: event.timeStamp },
    ];
    // The pattern follows the finger, as it does under a finger on the page.
    window.scrollTo({ top: current.startScroll - dy });
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!current.moved) {
      // A tap above or below the thumb moves a screen at a time.
      const tapY = event.clientY - event.currentTarget.getBoundingClientRect().top;
      if (tapY < thumbTop) window.scrollBy({ top: -viewport });
      else if (tapY > thumbTop + thumbHeight) window.scrollBy({ top: viewport });
      return;
    }
    const first = current.samples.find((s) => event.timeStamp - s.t <= FLICK_WINDOW_MS);
    const elapsed = first ? event.timeStamp - first.t : 0;
    if (!first || elapsed <= 0 || prefersReducedMotion()) return;
    // Finger moving down scrolls up, so the glide runs opposite to the finger.
    startGlide(-(event.clientY - first.y) / elapsed);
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
      className="fixed right-0 bottom-0 z-30 w-11 cursor-grab touch-none border-l border-ink/20 bg-paper/90 select-none focus-visible:outline-4 focus-visible:outline-thread active:cursor-grabbing"
      style={{ top: "calc(var(--app-header-height) + var(--pdf-toolbar-height))" }}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 rounded-full bg-ink/40"
        style={{ top: thumbTop, height: thumbHeight }}
      />
    </div>
  );
}
