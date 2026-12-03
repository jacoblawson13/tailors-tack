import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import type { PdfRegion } from "../lib/pdf";
import { validateClipTitle } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { TextField } from "./TextField";

// A drag shorter than this, as a share of the page, is a stray click, not a clip.
const MIN_SIZE = 0.01;
// How far one arrow-key press moves or resizes the box, as a share of the page.
const STEP = 0.02;
// Where Enter puts a box, so a keyboard user has something to move.
const STARTING_BOX: PdfRegion = { x: 0.25, y: 0.375, width: 0.5, height: 0.25 };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

interface ClipSelectorProps {
  pageNumber: number;
  /** The box on this page, if she has drawn one. */
  region: PdfRegion | null;
  hintId: string;
  navigation: RefObject<{ active: boolean; version: number }>;
  gestureVersion: number;
  /** A box placed or adjusted with the keyboard. */
  onSelect: (region: PdfRegion) => void;
  /** A box drawn by dragging. */
  onDrawn: (region: PdfRegion) => void;
  /** She wants to type a title: Enter on a box she already has. */
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Covers one page while the clip tool is on. Drag across it to draw a box. With
 * a keyboard: Enter puts a box in the middle, arrow keys move it, Shift + arrow
 * keys resize it, Escape removes it.
 */
export function ClipSelector({
  pageNumber,
  region,
  hintId,
  navigation,
  gestureVersion,
  onSelect,
  onDrawn,
  onConfirm,
  onCancel,
}: ClipSelectorProps) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const activePointer = useRef<number | null>(null);
  const beganAtVersion = useRef(0);
  // The box while she is still dragging; it only counts once she lets go.
  const [draft, setDraft] = useState<PdfRegion | null>(null);

  useLayoutEffect(() => {
    if (activePointer.current !== null && beganAtVersion.current < gestureVersion) {
      activePointer.current = null;
      start.current = null;
      setDraft(null);
    }
  }, [gestureVersion]);

  /** The pointer's position as fractions of the page, kept inside the page. */
  function pointAt(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return null;
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1),
    };
  }

  function boxTo(point: { x: number; y: number }): PdfRegion | null {
    if (!start.current) return null;
    return {
      x: Math.min(start.current.x, point.x),
      y: Math.min(start.current.y, point.y),
      width: Math.abs(point.x - start.current.x),
      height: Math.abs(point.y - start.current.y),
    };
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (region) onConfirm();
      else onSelect(STARTING_BOX);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const move = moves[event.key];
    if (!move || !region) return;
    event.preventDefault();
    const [dx, dy] = move;
    if (event.shiftKey) {
      onSelect({
        ...region,
        width: clamp(region.width + dx, MIN_SIZE, 1 - region.x),
        height: clamp(region.height + dy, MIN_SIZE, 1 - region.y),
      });
    } else {
      onSelect({
        ...region,
        x: clamp(region.x + dx, 0, 1 - region.width),
        y: clamp(region.y + dy, 0, 1 - region.height),
      });
    }
  }

  const shown = draft ?? region;
  return (
    <div
      role="application"
      aria-label={`Select an area on page ${String(pageNumber)}`}
      aria-describedby={hintId}
      tabIndex={0}
      // touch-none stops a drag from scrolling the page instead of drawing. Explicit
      // gesture suppression keeps Apple Pencil and fingers from triggering Safari actions.
      className="absolute inset-0 cursor-crosshair touch-none select-none [-webkit-touch-callout:none] focus-visible:outline-4 focus-visible:outline-thread"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (activePointer.current !== null || navigation.current.active) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const point = pointAt(event);
        if (!point) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        activePointer.current = event.pointerId;
        beganAtVersion.current = navigation.current.version;
        start.current = point;
        setDraft({ ...point, width: 0, height: 0 });
      }}
      onPointerMove={(event) => {
        if (event.pointerId !== activePointer.current) return;
        if (navigation.current.version !== beganAtVersion.current) {
          activePointer.current = null;
          start.current = null;
          setDraft(null);
          return;
        }
        const point = pointAt(event);
        const box = point && boxTo(point);
        if (box) setDraft(box);
      }}
      onPointerUp={(event) => {
        if (event.pointerId !== activePointer.current) return;
        activePointer.current = null;
        if (navigation.current.version !== beganAtVersion.current) {
          start.current = null;
          setDraft(null);
          return;
        }
        const point = pointAt(event);
        const box = point && boxTo(point);
        start.current = null;
        setDraft(null);
        if (box && box.width >= MIN_SIZE && box.height >= MIN_SIZE) onDrawn(box);
      }}
      onPointerCancel={() => {
        activePointer.current = null;
        start.current = null;
        setDraft(null);
      }}
      onLostPointerCapture={(event) => {
        if (event.pointerId !== activePointer.current) return;
        activePointer.current = null;
        start.current = null;
        setDraft(null);
      }}
    >
      {shown && (
        <div
          aria-hidden="true"
          className="absolute border-2 border-dashed border-thread bg-thread/10"
          style={{
            left: `${String(shown.x * 100)}%`,
            top: `${String(shown.y * 100)}%`,
            width: `${String(shown.width * 100)}%`,
            height: `${String(shown.height * 100)}%`,
          }}
        />
      )}
    </div>
  );
}

interface ClipFormProps {
  region: PdfRegion;
  /** Changes whenever the title box should take focus. */
  focusRequest: number;
  saving: boolean;
  serverError: string | undefined;
  onSave: (title: string, projectId?: number | null) => void;
  projects?: { id: number; name: string }[];
  defaultProjectId?: number | null;
  onCancel: () => void;
}

/** Floats below the box (above it near the bottom of a page) to title and save it. */
export function ClipForm({
  region,
  focusRequest,
  saving,
  serverError,
  onSave,
  projects = [],
  defaultProjectId = null,
  onCancel,
}: ClipFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const headingId = useId();
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState<number | null>(defaultProjectId);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (focusRequest > 0) formRef.current?.querySelector("input")?.focus();
  }, [focusRequest]);

  const bottom = region.y + region.height;
  const position =
    bottom < 0.75
      ? { top: `calc(${String(bottom * 100)}% + 0.5rem)` }
      : { bottom: `calc(${String((1 - region.y) * 100)}% + 0.5rem)` };

  return (
    <form
      ref={formRef}
      noValidate
      aria-labelledby={headingId}
      className="absolute inset-x-2 z-10 mx-auto max-w-sm space-y-3 rounded-md bg-white p-4 shadow-lg ring-1 ring-ink/20"
      style={position}
      onSubmit={(event) => {
        event.preventDefault();
        const problem = validateClipTitle(title);
        setError(problem);
        if (problem) {
          formRef.current?.querySelector("input")?.focus();
          return;
        }
        onSave(title, projectId);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <h2 id={headingId} className="font-semibold">
        Save this clip
      </h2>
      {serverError && <Alert>{serverError}</Alert>}
      <TextField
        label="Clip title (optional)"
        hint="Leave it blank to save an untitled clip."
        autoComplete="off"
        value={title}
        error={error}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      {projects.length > 0 && (
        <label className="block text-sm">
          Project for this clip
          <select
            className="mt-1 min-h-11 w-full rounded border border-line bg-white p-2"
            value={projectId ?? ""}
            onChange={(event) => {
              setProjectId(event.target.value ? Number(event.target.value) : null);
            }}
          >
            <option value="">Unassigned</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save clip"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
