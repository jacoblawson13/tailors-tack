import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";

import type { Stroke } from "../api/client";
import { errorMessage } from "../api/client";
import { useBatchEditStrokes, useDrawStroke, useStrokes } from "../api/queries";
import { partialErase } from "../lib/partialErase";
import { samplePdfColor } from "../lib/pdfColorSample";
import { extendLine, pathBetween, toPoint, type Point } from "../lib/strokes";
import { Button } from "./Button";

export type MarkupTool = "pen" | "eraser";

/** A line drawn but not yet saved. Shown at once so drawing never feels laggy. */
interface Draft {
  key: number;
  points: Point[];
  color: string;
  width: number;
}

interface MarkupLayerProps {
  patternId: number;
  pageNumber: number;
  /** The page's own size in PDF units: the drawing's coordinate space. */
  shape: { width: number; height: number };
  /** Whether the page is near the screen. Its lines are read only then. */
  near: boolean;
  /** The tool in her hand, or null when draw mode is off and the page just shows her lines. */
  tool: MarkupTool | null;
  color: string;
  /** Pen thickness as a fraction of the page's width. */
  width: number;
  /** Eraser radius, in screen pixels, independent of the pen thickness. */
  eraserRadius: number;
  /** Explicit eyedropper: sample the PDF on the next tap instead of drawing. */
  sampleColorOnTap: boolean;
  /** A PDF color was sampled with a tap or long press. */
  onColorSampled: (color: string) => void;
  /** Shared across all pages so a second finger cancels an unfinished mark. */
  navigation: RefObject<{ active: boolean; version: number }>;
  gestureVersion: number;
  hintId: string;
  /** A line was drawn and saved. */
  onDrawn: (stroke: Stroke) => void;
  /** One sweep of the eraser removed these lines. */
  onErased: (removed: Stroke[], added: Stroke[]) => void;
  /** Saving a line or erasing one failed. */
  onError: (message: string) => void;
  /** Reserve the reader-wide edit lock before touching a page. */
  beginEdit: () => boolean;
  /** Release it when the gesture is cancelled or the server finishes. */
  endEdit: () => void;
}

/**
 * Her drawings on one page: a see-through layer over the page, saved apart from
 * the PDF. In draw mode it also takes the pen or the eraser, from a mouse, a
 * finger or an Apple Pencil alike.
 */
export function MarkupLayer({
  patternId,
  pageNumber,
  shape,
  near,
  tool,
  color,
  width,
  eraserRadius,
  sampleColorOnTap,
  onColorSampled,
  navigation,
  gestureVersion,
  hintId,
  onDrawn,
  onErased,
  onError,
  beginEdit,
  endEdit,
}: MarkupLayerProps) {
  const strokes = useStrokes(patternId, pageNumber, near);
  const drawStroke = useDrawStroke(patternId);
  const batchEdit = useBatchEditStrokes(patternId);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const nextKey = useRef(0);
  // The line under the pen right now. A ref as well as state, so letting go always
  // saves every point, even ones from moves React has not rendered yet.
  const live = useRef<Draft | null>(null);
  // One pointer draws at a time; a resting palm or a second finger is ignored.
  const activePointer = useRef<number | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useRef<{
    pointerId: number;
    x: number;
    y: number;
    target: HTMLDivElement;
  } | null>(null);
  const sampledOnPress = useRef(false);
  const beganAtVersion = useRef(0);
  // All eraser marks commit as one atomic edit on release, never mid-pinch.
  const erasePath = useRef<Point[]>([]);
  const lastEraserPoint = useRef<Point | null>(null);
  const savingEraser = useRef(false);
  const editHeld = useRef(false);
  const releaseHeldEdit = useCallback(() => {
    if (!editHeld.current) return;
    editHeld.current = false;
    endEdit();
  }, [endEdit]);
  // A stroke is only written to the server when the finger/mouse is released.
  // This preview renders the surviving fragments immediately during a sweep.
  const eraseSource = useRef<Stroke[]>([]);
  const erasePreviewRef = useRef<Map<number, Point[][]> | null>(null);
  const [erasePreview, setErasePreview] = useState<Map<number, Point[][]> | null>(null);
  const eraseProblem = useRef<string | null>(null);
  const [eraserCursor, setEraserCursor] = useState<{
    at: Point;
    radius: number;
  } | null>(null);

  const saved = strokes.data ?? [];

  function clearHoldTimer() {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    holdStart.current = null;
  }

  useEffect(() => {
    return () => {
      if (holdTimer.current !== null) clearTimeout(holdTimer.current);
      // A page can unmount during an unfinished gesture. Don't strand the
      // reader-wide lock; server writes release it in their promise.finally.
      releaseHeldEdit();
    };
  }, [releaseHeldEdit]);

  function samplePageAt(target: HTMLDivElement, x: number, y: number) {
    const canvas =
      target.closest("figure")?.querySelector<HTMLCanvasElement>("canvas[data-pdf-page-canvas]") ??
      null;
    const sampled = samplePdfColor(canvas, x, y);
    if (sampled === null) {
      onError("That PDF colour is unavailable. Try again after the page finishes loading.");
    } else {
      onColorSampled(sampled);
    }
  }

  function cancelDraft() {
    const dropped = live.current;
    live.current = null;
    if (dropped) setDrafts((all) => all.filter((draft) => draft.key !== dropped.key));
  }

  /** Every position the pointer passed through since the last event: smoother Pencil lines. */
  function pointsOf(event: PointerEvent<HTMLDivElement>): Point[] {
    const bounds = event.currentTarget.getBoundingClientRect();
    const native = event.nativeEvent;
    const events =
      typeof native.getCoalescedEvents === "function" && native.getCoalescedEvents().length > 0
        ? native.getCoalescedEvents()
        : [native];
    return events
      .map((e) => toPoint(e.clientX, e.clientY, bounds))
      .filter((point): point is Point => point !== null);
  }

  function screenSize(event: PointerEvent<HTMLDivElement>) {
    const { width: w, height: h } = event.currentTarget.getBoundingClientRect();
    return { width: w, height: h };
  }

  function collectEraserPoints(reported: Point[], size: { width: number; height: number }) {
    const nextPoints: Point[] = [];
    for (const point of reported) {
      const from = lastEraserPoint.current;
      const between = from
        ? pathBetween(from, point, Math.max(1, eraserRadius / 2), size)
        : [point];
      erasePath.current.push(...between);
      nextPoints.push(...between);
      lastEraserPoint.current = point;
    }
    const last = reported.at(-1);
    if (last && size.width > 0) {
      setEraserCursor({ at: last, radius: (eraserRadius * shape.width) / size.width });
    }
    if (nextPoints.length === 0 || eraseProblem.current) return;

    // Work from the *previously displayed fragments*, not the original lines.
    // Only the new portion of this sweep is processed, so a long drag does not
    // recalculate the whole path on every pointer move.
    const next = new Map(erasePreviewRef.current ?? []);
    try {
      for (const stroke of eraseSource.current) {
        const current = next.get(stroke.id) ?? [stroke.points as Point[]];
        let touched = false;
        const remaining: Point[][] = [];

        for (const fragment of current) {
          const result = partialErase(fragment, stroke.width, nextPoints, eraserRadius, size);

          if (result === null) {
            remaining.push(fragment);
          } else {
            touched = true;
            remaining.push(...result);
          }
        }

        if (touched) {
          next.set(stroke.id, remaining);
        }
      }
      const survivingCount = Array.from(next.values()).reduce(
        (total, fragments) => total + fragments.length,
        0,
      );
      if (next.size > 100 || survivingCount > 100) {
        throw new Error("That erase affects too many pieces. Try a shorter sweep.");
      }
      erasePreviewRef.current = next;
      setErasePreview(next);
    } catch (error) {
      eraseProblem.current =
        error instanceof Error ? error.message : "Couldn't calculate that erase.";
      erasePreviewRef.current = null;
      setErasePreview(null);
    }
  }

  const discardEraserPreview = useCallback(() => {
    releaseHeldEdit();
    eraseSource.current = [];
    erasePath.current = [];
    lastEraserPoint.current = null;
    eraseProblem.current = null;
    erasePreviewRef.current = null;
    setErasePreview(null);
    setEraserCursor(null);
  }, [releaseHeldEdit]);

  function finishEraser() {
    const path = erasePath.current;
    const preview = erasePreviewRef.current;
    const problem = eraseProblem.current;
    erasePath.current = [];
    lastEraserPoint.current = null;
    setEraserCursor(null);
    if (problem) {
      onError(problem);
      discardEraserPreview();
      return;
    }
    if (path.length === 0 || !preview || preview.size === 0) {
      discardEraserPreview();
      return;
    }
    const removed = eraseSource.current.filter((stroke) => preview.has(stroke.id));
    const create = removed.flatMap((stroke) =>
      (preview.get(stroke.id) ?? []).map((points) => ({
        page_number: stroke.page_number,
        points,
        color: stroke.color,
        width: stroke.width,
      })),
    );
    // Keep the exact preview visible until the API either commits the fragments
    // or fails. The mutation updates the query cache before its success callback.
    savingEraser.current = true;
    editHeld.current = false; // The lock stays held until the API settles.
    void batchEdit
      .mutateAsync({ erase_ids: removed.map((stroke) => stroke.id), create })
      .then((result) => {
        discardEraserPreview();
        onErased(removed, result.created);
      })
      .catch((error: unknown) => {
        discardEraserPreview();
        onError(`That line wasn’t erased. ${errorMessage(error)}`);
      })
      .finally(() => {
        savingEraser.current = false;
        endEdit();
      });
  }

  const abandonMark = useCallback(() => {
    activePointer.current = null;
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    holdStart.current = null;
    sampledOnPress.current = false;
    const dropped = live.current;
    live.current = null;
    discardEraserPreview();
    if (dropped) setDrafts((all) => all.filter((draft) => draft.key !== dropped.key));
  }, [discardEraserPreview]);

  useLayoutEffect(() => {
    if (activePointer.current !== null && beganAtVersion.current < gestureVersion) abandonMark();
  }, [gestureVersion, abandonMark]);

  function finishLine() {
    const draft = live.current;
    live.current = null;
    if (!draft) {
      releaseHeldEdit();
      return;
    }
    editHeld.current = false; // Keep the lock through the response, not just pointer-up.
    void drawStroke
      .mutateAsync({
        page_number: pageNumber,
        points: draft.points,
        color: draft.color,
        width: draft.width,
      })
      .then(onDrawn)
      .catch((error: unknown) => {
        onError(`That line wasn’t saved. ${errorMessage(error)}`);
      })
      .finally(() => {
        setDrafts((all) => all.filter((d) => d.key !== draft.key));
        endEdit();
      });
  }

  // The stored strokes are not changed until the backend accepts the edit.
  // During a drag, display only surviving pieces plus untouched strokes.
  const displayed = saved.flatMap((stroke) => {
    const pieces = erasePreview?.get(stroke.id);
    const fragments = pieces ?? [stroke.points as Point[]];
    return fragments.map((points, index) => ({
      key: `${String(stroke.id)}-${String(index)}`,
      points,
      color: stroke.color,
      width: stroke.width,
    }));
  });
  const lineCount = displayed.length;
  return (
    <>
      {(lineCount > 0 || drafts.length > 0 || eraserCursor !== null) && (
        <svg
          role="img"
          aria-label={`Drawings on page ${String(pageNumber)}: ${String(lineCount)} ${
            lineCount === 1 ? "line" : "lines"
          }`}
          viewBox={`0 0 ${String(shape.width)} ${String(shape.height)}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {displayed.map((stroke) => (
            <Line
              key={stroke.key}
              points={stroke.points}
              color={stroke.color}
              width={stroke.width}
              shape={shape}
            />
          ))}
          {drafts.map((draft) => (
            <Line
              key={`draft-${String(draft.key)}`}
              points={draft.points}
              color={draft.color}
              width={draft.width}
              shape={shape}
            />
          ))}
          {tool === "eraser" && eraserCursor && (
            <circle
              data-testid="eraser-brush-outline"
              cx={eraserCursor.at[0] * shape.width}
              cy={eraserCursor.at[1] * shape.height}
              r={eraserCursor.radius}
              fill="white"
              fillOpacity="0.12"
              stroke="currentColor"
              strokeOpacity="0.65"
              strokeWidth={Math.max(shape.width / 500, 0.5)}
            />
          )}
        </svg>
      )}
      {strokes.isError && (
        <div
          role="alert"
          className="absolute inset-x-4 bottom-4 flex items-center gap-3 rounded-md bg-white p-3 shadow"
        >
          <p>Your drawings on page {pageNumber} couldn’t be loaded.</p>
          <Button
            variant="secondary"
            onClick={() => {
              void strokes.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {tool && (
        <div
          role="application"
          aria-label={`${tool === "pen" ? "Draw" : "Erase"} on page ${String(pageNumber)}`}
          aria-describedby={hintId}
          // A single finger draws. Two fingers are handled by the reader viewport,
          // which cancels the current mark before zooming or panning.
          className={`absolute inset-0 touch-none select-none ${
            tool === "pen" ? "cursor-crosshair" : "cursor-cell"
          }`}
          onPointerDown={(event) => {
            if (activePointer.current !== null || navigation.current.active || savingEraser.current)
              return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            const points = pointsOf(event);
            if (points.length === 0) return;
            if (!(tool === "pen" && sampleColorOnTap)) {
              if (!beginEdit()) return;
              editHeld.current = true;
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            activePointer.current = event.pointerId;
            sampledOnPress.current = false;
            beganAtVersion.current = navigation.current.version;
            if (tool === "pen" && sampleColorOnTap) {
              sampledOnPress.current = true;
              samplePageAt(event.currentTarget, event.clientX, event.clientY);
              return;
            }
            if (tool === "eraser") {
              eraseSource.current = saved.slice();
              erasePreviewRef.current = null;
              eraseProblem.current = null;
              collectEraserPoints(points, screenSize(event));
              return;
            }
            const draft = { key: nextKey.current++, points: points.slice(0, 1), color, width };
            live.current = draft;
            setDrafts((all) => [...all, draft]);
            // Holding a still pointer samples the *underlying PDF canvas*. A drag
            // immediately cancels the timer and behaves as an ordinary pen stroke.
            holdStart.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              target: event.currentTarget,
            };
            holdTimer.current = setTimeout(() => {
              const origin = holdStart.current;
              if (
                !origin ||
                activePointer.current !== origin.pointerId ||
                navigation.current.active
              )
                return;
              sampledOnPress.current = true;
              clearHoldTimer();
              cancelDraft();
              releaseHeldEdit();
              samplePageAt(origin.target, origin.x, origin.y);
            }, 1000);
          }}
          onPointerMove={(event) => {
            if (event.pointerId !== activePointer.current) return;
            if (navigation.current.version !== beganAtVersion.current) {
              abandonMark();
              return;
            }
            if (sampledOnPress.current) return;
            const hold = holdStart.current;
            if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) {
              clearHoldTimer();
            }
            const points = pointsOf(event);
            const size = screenSize(event);
            if (tool === "eraser") {
              collectEraserPoints(points, size);
              return;
            }
            const current = live.current;
            if (!current) return;
            const extended = points.reduce(
              (line, point) => extendLine(line, point, size),
              current.points,
            );
            if (extended === current.points) return;
            const draft = { ...current, points: extended };
            live.current = draft;
            setDrafts((all) => all.map((d) => (d.key === draft.key ? draft : d)));
          }}
          onPointerUp={(event) => {
            if (event.pointerId !== activePointer.current) return;
            if (navigation.current.version !== beganAtVersion.current) {
              abandonMark();
              return;
            }
            // Explicit eyedropper taps and long presses never save a dot.
            clearHoldTimer();
            if (sampledOnPress.current) {
              sampledOnPress.current = false;
              activePointer.current = null;
              releaseHeldEdit();
              return;
            }
            // Pointer-up can contain the last position after Safari drops the last move.
            // Add it before saving so fast or short Pencil strokes are not shortened.
            const points = pointsOf(event);
            activePointer.current = null;
            if (tool === "eraser") {
              const size = screenSize(event);
              collectEraserPoints(points, size);
              finishEraser();
            } else if (live.current) {
              const size = screenSize(event);
              const extended = points.reduce(
                (line, point) => extendLine(line, point, size),
                live.current.points,
              );
              if (extended !== live.current.points) {
                live.current = { ...live.current, points: extended };
                setDrafts((all) =>
                  all.map((draft) =>
                    draft.key === live.current?.key ? { ...draft, points: extended } : draft,
                  ),
                );
              }
              activePointer.current = null;
              finishLine();
            } else {
              activePointer.current = null;
              releaseHeldEdit();
            }
          }}
          onPointerCancel={(event) => {
            // The browser took the pointer away (a system gesture): drop the line.
            if (event.pointerId !== activePointer.current) return;
            // A cancelled finger gesture must never erase or save a partial line.
            abandonMark();
          }}
          onLostPointerCapture={(event) => {
            // Safari can release capture before delivering a final pointer-up event.
            if (event.pointerId !== activePointer.current) return;
            if (navigation.current.version !== beganAtVersion.current) {
              abandonMark();
              return;
            }
            activePointer.current = null;
            clearHoldTimer();
            if (sampledOnPress.current) {
              sampledOnPress.current = false;
              releaseHeldEdit();
              return;
            }
            if (tool === "eraser") finishEraser();
            else finishLine();
          }}
        />
      )}
    </>
  );
}

/** One saved or drawn line, in the page's own units (`shape`). */
export function Line({
  points,
  color,
  width,
  shape,
}: {
  points: Point[];
  color: string;
  width: number;
  shape: { width: number; height: number };
}) {
  const thickness = width * shape.width;
  const [first, ...rest] = points;
  if (!first) return null;
  if (rest.length === 0) {
    // A tap: a dot as wide as the pen.
    return (
      <circle
        cx={first[0] * shape.width}
        cy={first[1] * shape.height}
        r={thickness / 2}
        fill={color}
      />
    );
  }
  return (
    <polyline
      points={points
        .map(([x, y]) => `${String(x * shape.width)},${String(y * shape.height)}`)
        .join(" ")}
      fill="none"
      stroke={color}
      strokeWidth={thickness}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
