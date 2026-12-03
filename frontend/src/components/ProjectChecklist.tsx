import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type SubmitEvent,
} from "react";

import { errorMessage, type ChecklistStep } from "../api/client";
import {
  useAddStep,
  useChecklist,
  useMoveStep,
  useRemoveStep,
  useRenameStep,
  useSetStepDone,
} from "../api/queries";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { Button } from "./Button";
import { Disclosure } from "./Disclosure";
import { OutcomeLine } from "./Outcome";
import { TextField } from "./TextField";
import type { Outcome } from "../lib/useFolderDrop";

/** The most a step can say; the API refuses more. */
export const STEP_MAX_LENGTH = 200;

/** "3 of 9 steps done". */
export function stepsLabel(done: number, total: number): string {
  return `${String(done)} of ${String(total)} ${total === 1 ? "step" : "steps"} done`;
}

/** The message for a step's text box, or "" when it can be saved. */
export function stepTextError(text: string): string {
  if (!text.trim()) return "Write what the step is.";
  if (text.trim().length > STEP_MAX_LENGTH)
    return `Keep a step to ${String(STEP_MAX_LENGTH)} characters or fewer.`;
  return "";
}

/** Where this browser remembers whether a project's checklist was left folded. */
export function checklistOpenKey(projectId: number): string {
  return `tailors-tack:project-checklist-open:${String(projectId)}`;
}

/**
 * A project's checklist: tick steps off, add, rename, reorder (drag, keyboard or ⋯ menu)
 * and remove them. It folds away under its heading and says how far along it is while
 * folded.
 */
export function ProjectChecklist({ projectId }: { projectId: number }) {
  const checklist = useChecklist(projectId);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const report = (next: Outcome | null, focus?: boolean) => {
    setOutcome(next);
    if (focus) outcomeRef.current?.focus();
  };

  let body;
  let summary: string;
  if (checklist.isPending) {
    summary = "Loading…";
    body = (
      <p role="status" className="mt-2 text-muted">
        Loading the checklist…
      </p>
    );
  } else if (checklist.isError) {
    summary = "Couldn’t load the checklist.";
    body = (
      <div role="alert" className="mt-2 space-y-3">
        <p>We couldn’t load the checklist. {errorMessage(checklist.error)}</p>
        <Button
          variant="secondary"
          disabled={checklist.isRefetching}
          onClick={() => void checklist.refetch()}
        >
          {checklist.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  } else {
    const steps = checklist.data;
    const done = steps.filter((step) => step.done).length;
    summary = steps.length === 0 ? "No steps yet." : stepsLabel(done, steps.length);
    body = (
      <>
        <p className="mt-2 text-sm text-muted">{summary}</p>
        {steps.length > 0 && <StepList projectId={projectId} steps={steps} onOutcome={report} />}
        <AddStepForm projectId={projectId} onOutcome={setOutcome} />
      </>
    );
  }

  return (
    <Disclosure
      title="Checklist"
      summary={summary}
      storageKey={checklistOpenKey(projectId)}
      defaultOpen
      className="mt-6 shadow-card"
    >
      {body}
      <OutcomeLine ref={outcomeRef} outcome={outcome} />
    </Disclosure>
  );
}

/** A step being dragged: where it started, where it would land, and how far it has moved. */
interface Drag {
  stepId: number;
  from: number;
  over: number;
  offset: number;
  /** How far the steps it passes slide to make room: its height plus the gap. */
  room: number;
}

/** Measured when a drag starts, so moving the pointer does not measure the page again. */
interface DragStart {
  pointerId: number;
  startY: number;
  /** The middle of each row, top to bottom, as the drag started. */
  middles: number[];
}

/** Which slot a dragged row would land in: how many of the other rows its middle is past. */
export function landingIndex(middles: number[], from: number, offset: number): number {
  const centre = (middles[from] ?? 0) + offset;
  return middles.filter((middle, index) => index !== from && middle < centre).length;
}

/** How far row `index` slides while row `from` is dragged over slot `over`. */
export function slideFor(index: number, from: number, over: number, room: number): number {
  if (from < index && index <= over) return -room;
  if (over <= index && index < from) return room;
  return 0;
}

/** The steps, which she can drag into a new order by their handles. */
function StepList({
  projectId,
  steps,
  onOutcome,
}: {
  projectId: number;
  steps: ChecklistStep[];
  onOutcome: (outcome: Outcome | null, focus?: boolean) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const start = useRef<DragStart | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const hintId = useId();
  const move = useMoveStep();

  const moveTo = (step: ChecklistStep, position: number) => {
    onOutcome(null);
    move.mutate(
      { projectId, stepId: step.id, position },
      {
        onSuccess: () => {
          onOutcome({ ok: true, text: `Moved “${step.text}” to step ${String(position)}.` });
        },
        onError: (error) => {
          onOutcome({ ok: false, text: `Couldn’t move “${step.text}”. ${errorMessage(error)}` });
        },
      },
    );
  };

  const grab = (index: number, step: ChecklistStep) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || listRef.current === null) return;
    event.preventDefault();
    const rows = Array.from(listRef.current.children) as HTMLElement[];
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const here = boxes[index];
    const next = boxes[index + 1] ?? boxes[index - 1];
    const gap = here && next ? Math.abs(next.top - here.top) - here.height : 0;
    start.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      middles: boxes.map((box) => box.top + box.height / 2),
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Not every browser (or test DOM) can capture; moves still reach the handle.
    }
    onOutcome(null);
    setDrag({
      stepId: step.id,
      from: index,
      over: index,
      offset: 0,
      room: (here?.height ?? 0) + Math.max(gap, 0),
    });
  };

  const follow = (event: PointerEvent<HTMLElement>) => {
    const began = start.current;
    if (began === null || drag === null || event.pointerId !== began.pointerId) return;
    const offset = event.clientY - began.startY;
    setDrag({ ...drag, offset, over: landingIndex(began.middles, drag.from, offset) });
  };

  const drop = (step: ChecklistStep) => (event: PointerEvent<HTMLElement>) => {
    const began = start.current;
    if (began === null || drag === null || event.pointerId !== began.pointerId) return;
    start.current = null;
    setDrag(null);
    if (drag.over !== drag.from) moveTo(step, drag.over + 1);
  };

  const cancel = () => {
    start.current = null;
    setDrag(null);
  };

  const nudge = (index: number, step: ChecklistStep) => (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      moveTo(step, index);
    } else if (event.key === "ArrowDown" && index < steps.length - 1) {
      event.preventDefault();
      moveTo(step, index + 2);
    }
  };

  return (
    <>
      <p id={hintId} className="sr-only">
        Drag a step by its handle, or press the up or down arrow on the handle, to change the order.
      </p>
      <ol
        ref={listRef}
        aria-label="Steps"
        className={`mt-3 space-y-1 ${drag ? "select-none" : ""}`}
      >
        {steps.map((step, index) => {
          const dragging = drag?.stepId === step.id;
          const shift = drag
            ? dragging
              ? drag.offset
              : slideFor(index, drag.from, drag.over, drag.room)
            : 0;
          return (
            <StepRow
              key={step.id}
              projectId={projectId}
              step={step}
              index={index}
              count={steps.length}
              dragging={dragging}
              shift={shift}
              handle={{
                hintId,
                onPointerDown: grab(index, step),
                onPointerMove: follow,
                onPointerUp: drop(step),
                onPointerCancel: cancel,
                onKeyDown: nudge(index, step),
              }}
              onMove={(position) => {
                moveTo(step, position);
              }}
              onOutcome={onOutcome}
            />
          );
        })}
      </ol>
    </>
  );
}

interface HandleProps {
  hintId: string;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

function StepRow({
  projectId,
  step,
  index,
  count,
  dragging,
  shift,
  handle,
  onMove,
  onOutcome,
}: {
  projectId: number;
  step: ChecklistStep;
  index: number;
  count: number;
  dragging: boolean;
  /** How far the row is drawn from its place while a step is dragged, in pixels. */
  shift: number;
  handle: HandleProps;
  onMove: (position: number) => void;
  onOutcome: (outcome: Outcome | null, focus?: boolean) => void;
}) {
  const checkboxId = useId();
  const menu = useActionMenu();
  const [renaming, setRenaming] = useState(false);
  const setDone = useSetStepDone();
  const remove = useRemoveStep();

  if (renaming) {
    return (
      <li>
        <RenameStepForm
          projectId={projectId}
          step={step}
          onDone={(outcome) => {
            setRenaming(false);
            onOutcome(outcome);
          }}
        />
      </li>
    );
  }

  const failed = (what: string) => (error: Error) => {
    onOutcome({ ok: false, text: `Couldn’t ${what} “${step.text}”. ${errorMessage(error)}` });
  };
  const items: MenuItem[] = [
    {
      label: "Rename…",
      onSelect: () => {
        onOutcome(null);
        setRenaming(true);
      },
    },
    ...(index > 0
      ? [
          {
            label: "Move up",
            onSelect: () => {
              onMove(index);
            },
          },
        ]
      : []),
    ...(index < count - 1
      ? [
          {
            label: "Move down",
            onSelect: () => {
              onMove(index + 2);
            },
          },
        ]
      : []),
    {
      label: "Remove",
      onSelect: () => {
        onOutcome(null);
        remove.mutate(
          { projectId, stepId: step.id },
          {
            onSuccess: () => {
              onOutcome({ ok: true, text: `Removed “${step.text}”.` }, true);
            },
            onError: failed("remove"),
          },
        );
      },
    },
  ];

  return (
    <li
      style={shift === 0 ? undefined : { transform: `translateY(${String(shift)}px)` }}
      className={`relative flex items-center gap-2 rounded-control px-1 ${
        dragging
          ? "z-10 bg-white shadow-card ring-2 ring-sky"
          : "transition-transform duration-150 hover:bg-wash"
      }`}
    >
      <button
        type="button"
        aria-label={`Reorder ${step.text}`}
        aria-describedby={handle.hintId}
        onPointerDown={handle.onPointerDown}
        onPointerMove={handle.onPointerMove}
        onPointerUp={handle.onPointerUp}
        onPointerCancel={handle.onPointerCancel}
        onKeyDown={handle.onKeyDown}
        className={`flex min-h-11 w-8 shrink-0 touch-none items-center justify-center rounded-control text-lg text-muted hover:bg-wash hover:text-navy ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <input
        id={checkboxId}
        type="checkbox"
        checked={step.done}
        onChange={(event) => {
          onOutcome(null);
          setDone.mutate(
            { projectId, stepId: step.id, done: event.target.checked },
            { onError: failed(event.target.checked ? "tick" : "untick") },
          );
        }}
        className="size-5 shrink-0 accent-thread"
      />
      <label
        htmlFor={checkboxId}
        className={`min-h-11 flex-1 py-2.5 break-words ${step.done ? "text-muted line-through" : ""}`}
      >
        {step.text}
      </label>
      <MenuButton menu={menu} label={`More for ${step.text}`} />
      {menu.open && <ActionMenu menu={menu} label={step.text} items={items} />}
    </li>
  );
}

function RenameStepForm({
  projectId,
  step,
  onDone,
}: {
  projectId: number;
  step: ChecklistStep;
  onDone: (outcome: Outcome | null) => void;
}) {
  const [text, setText] = useState(step.text);
  const [error, setError] = useState("");
  const rename = useRenameStep();

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const problem = stepTextError(text);
    setError(problem);
    if (problem) return;
    rename.mutate(
      { projectId, stepId: step.id, text: text.trim() },
      {
        onSuccess: (saved) => {
          onDone({ ok: true, text: `Renamed to “${saved.text}”.` });
        },
        onError: (failure) => {
          setError(errorMessage(failure));
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2 py-1">
      <TextField
        label={`Rename “${step.text}”`}
        value={text}
        error={error || undefined}
        maxLength={STEP_MAX_LENGTH}
        autoFocus
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-48 flex-1"
      />
      <Button type="submit" disabled={rename.isPending}>
        {rename.isPending ? "Saving…" : "Save"}
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          onDone(null);
        }}
      >
        Cancel
      </Button>
    </form>
  );
}

function AddStepForm({
  projectId,
  onOutcome,
}: {
  projectId: number;
  onOutcome: (outcome: Outcome | null) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const add = useAddStep();

  function submit(event: SubmitEvent) {
    event.preventDefault();
    onOutcome(null);
    const problem = stepTextError(text);
    setError(problem);
    if (problem) return;
    add.mutate(
      { projectId, text: text.trim() },
      {
        onSuccess: (saved) => {
          setText("");
          onOutcome({ ok: true, text: `Added “${saved.text}”.` });
        },
        onError: (failure) => {
          setError(errorMessage(failure));
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 flex flex-wrap items-end gap-2">
      <TextField
        label="New step"
        value={text}
        error={error || undefined}
        maxLength={STEP_MAX_LENGTH}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-48 flex-1"
      />
      <Button type="submit" disabled={add.isPending}>
        {add.isPending ? "Adding…" : "Add step"}
      </Button>
    </form>
  );
}

/** A downloaded project's checklist while offline: read-only, as it was saved. */
export function SavedChecklist({ steps }: { steps: ChecklistStep[] | undefined }) {
  return (
    <section
      aria-labelledby="saved-checklist"
      className="mt-6 rounded-card border border-line bg-white p-4 shadow-card"
    >
      <h2 id="saved-checklist" className="text-lg font-semibold">
        Checklist
      </h2>
      {steps === undefined ? (
        <p className="mt-1 text-sm text-muted">
          This download was made before checklists. Reconnect to see it.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">
            {steps.length === 0
              ? "No steps yet."
              : stepsLabel(steps.filter((step) => step.done).length, steps.length)}{" "}
            Ticking steps needs a connection.
          </p>
          {steps.length > 0 && (
            <ol aria-label="Steps" className="mt-3 space-y-1">
              {steps.map((step) => (
                <li key={step.id} className="flex min-h-11 items-center gap-2 px-1">
                  <span aria-hidden="true" className="w-5 text-center font-bold">
                    {step.done ? "✓" : "○"}
                  </span>
                  <span className={step.done ? "text-muted line-through" : ""}>{step.text}</span>
                  <span className="sr-only">{step.done ? ", done" : ", not done"}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
