import { useRef, useState, type PointerEvent } from "react";

import type { Stroke } from "../api/client";
import { errorMessage } from "../api/client";
import { useDrawStroke, useEraseStroke, useStrokes } from "../api/queries";
import { extendLine, pathBetween, toPoint, touchesLine, type Point } from "../lib/strokes";
import { Button } from "./Button";

export type MarkupTool = "pen" | "eraser";

// The eraser reaches this far around the pointer, in screen pixels: about a fingertip.
const ERASER_RADIUS_PX = 12;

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
  hintId: string;
  /** A line was drawn and saved. */
  onDrawn: (stroke: Stroke) => void;
  /** One sweep of the eraser removed these lines. */
  onErased: (strokes: Stroke[]) => void;
  /** Saving a line or erasing one failed. */
  onError: (message: string) => void;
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
  hintId,
  onDrawn,
  onErased,
  onError,
}: MarkupLayerProps) {
  const strokes = useStrokes(patternId, pageNumber, near);
  const drawStroke = useDrawStroke(patternId);
  const eraseStroke = useEraseStroke(patternId);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const nextKey = useRef(0);
  // The line under the pen right now. A ref as well as state, so letting go always
  // saves every point, even ones from moves React has not rendered yet.
  const live = useRef<Draft | null>(null);
  // One pointer draws at a time; a resting palm or a second finger is ignored.
  const activePointer = useRef<number | null>(null);
  // Where the eraser was at the last report, to fill in the path from there.
  const lastEraserPoint = useRef<Point | null>(null);
  // The lines this sweep of the eraser has removed so far, and their saves.
  const sweep = useRef<{ ids: Set<number>; erasing: Promise<Stroke | null>[] }>({
    ids: new Set(),
    erasing: [],
  });

  const saved = strokes.data ?? [];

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

  function eraseAt(reported: Point[], size: { width: number; height: number }) {
    const points: Point[] = [];
    for (const point of reported) {
      const from = lastEraserPoint.current;
      points.push(...(from ? pathBetween(from, point, ERASER_RADIUS_PX / 2, size) : [point]));
      lastEraserPoint.current = point;
    }
    for (const stroke of saved) {
      if (sweep.current.ids.has(stroke.id)) continue;
      const line = { points: stroke.points as Point[], width: stroke.width };
      if (!points.some((at) => touchesLine(at, ERASER_RADIUS_PX, line, size))) continue;
      sweep.current.ids.add(stroke.id);
      sweep.current.erasing.push(
        eraseStroke.mutateAsync(stroke).then(
          () => stroke,
          (error: unknown) => {
            onError(`That line wasn’t erased. ${errorMessage(error)}`);
            return null;
          },
        ),
      );
    }
  }

  function finishSweep() {
    lastEraserPoint.current = null;
    const { erasing } = sweep.current;
    sweep.current = { ids: new Set(), erasing: [] };
    if (erasing.length === 0) return;
    void Promise.all(erasing).then((results) => {
      const erased = results.filter((s): s is Stroke => s !== null);
      if (erased.length > 0) onErased(erased);
    });
  }

  function finishLine() {
    const draft = live.current;
    live.current = null;
    if (!draft) return;
    drawStroke.mutate(
      { page_number: pageNumber, points: draft.points, color: draft.color, width: draft.width },
      {
        onSuccess: (stroke) => {
          onDrawn(stroke);
        },
        onError: (error) => {
          onError(`That line wasn’t saved. ${errorMessage(error)}`);
        },
        onSettled: () => {
          setDrafts((all) => all.filter((d) => d.key !== draft.key));
        },
      },
    );
  }

  const lineCount = saved.length;
  return (
    <>
      {(lineCount > 0 || drafts.length > 0) && (
        <svg
          role="img"
          aria-label={`Drawings on page ${String(pageNumber)}: ${String(lineCount)} ${
            lineCount === 1 ? "line" : "lines"
          }`}
          viewBox={`0 0 ${String(shape.width)} ${String(shape.height)}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {saved.map((stroke) => (
            <Line
              key={stroke.id}
              points={stroke.points as Point[]}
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
          // touch-none: a finger or Pencil draws instead of scrolling (the side bar scrolls).
          className={`absolute inset-0 touch-none select-none ${
            tool === "pen" ? "cursor-crosshair" : "cursor-cell"
          }`}
          onPointerDown={(event) => {
            if (activePointer.current !== null) return;
            if (event.pointerType === "mouse" && event.button !== 0) return;
            const points = pointsOf(event);
            if (points.length === 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            activePointer.current = event.pointerId;
            if (tool === "eraser") {
              eraseAt(points, screenSize(event));
              return;
            }
            const draft = { key: nextKey.current++, points: points.slice(0, 1), color, width };
            live.current = draft;
            setDrafts((all) => [...all, draft]);
          }}
          onPointerMove={(event) => {
            if (event.pointerId !== activePointer.current) return;
            const points = pointsOf(event);
            const size = screenSize(event);
            if (tool === "eraser") {
              eraseAt(points, size);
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
            // Pointer-up can contain the last position after Safari drops the last move.
            // Add it before saving so fast or short Pencil strokes are not shortened.
            const points = pointsOf(event);
            activePointer.current = null;
            if (tool === "eraser") {
              eraseAt(points, screenSize(event));
              finishSweep();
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
            }
          }}
          onPointerCancel={(event) => {
            // The browser took the pointer away (a system gesture): drop the line.
            if (event.pointerId !== activePointer.current) return;
            activePointer.current = null;
            const dropped = live.current;
            live.current = null;
            if (tool === "eraser") finishSweep();
            else if (dropped) setDrafts((all) => all.filter((d) => d.key !== dropped.key));
          }}
          onLostPointerCapture={(event) => {
            // Safari can release capture before delivering a final pointer-up event.
            if (event.pointerId !== activePointer.current) return;
            activePointer.current = null;
            if (tool === "eraser") finishSweep();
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
