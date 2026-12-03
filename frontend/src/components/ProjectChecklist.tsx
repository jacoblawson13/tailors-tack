import { useId, useRef, useState, type SubmitEvent } from "react";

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

/** A project's checklist: tick steps off, add, rename, reorder and remove them. */
export function ProjectChecklist({ projectId }: { projectId: number }) {
  const checklist = useChecklist(projectId);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const outcomeRef = useRef<HTMLParagraphElement>(null);

  let body;
  if (checklist.isPending) {
    body = (
      <p role="status" className="mt-2 text-muted">
        Loading the checklist…
      </p>
    );
  } else if (checklist.isError) {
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
    body = (
      <>
        <p className="mt-1 text-sm text-muted">
          {steps.length === 0 ? "No steps yet." : stepsLabel(done, steps.length)}
        </p>
        {steps.length > 0 && (
          <ol aria-label="Steps" className="mt-3 space-y-1">
            {steps.map((step, index) => (
              <StepRow
                key={step.id}
                projectId={projectId}
                step={step}
                index={index}
                count={steps.length}
                onOutcome={(next, focus) => {
                  setOutcome(next);
                  if (focus) outcomeRef.current?.focus();
                }}
              />
            ))}
          </ol>
        )}
        <AddStepForm projectId={projectId} onOutcome={setOutcome} />
      </>
    );
  }

  return (
    <section
      aria-labelledby={`checklist-${String(projectId)}`}
      className="mt-6 rounded-card border border-line bg-white p-4 shadow-card"
    >
      <h2 id={`checklist-${String(projectId)}`} className="text-lg font-semibold">
        Checklist
      </h2>
      {body}
      <OutcomeLine ref={outcomeRef} outcome={outcome} />
    </section>
  );
}

function StepRow({
  projectId,
  step,
  index,
  count,
  onOutcome,
}: {
  projectId: number;
  step: ChecklistStep;
  index: number;
  count: number;
  onOutcome: (outcome: Outcome | null, focus?: boolean) => void;
}) {
  const checkboxId = useId();
  const menu = useActionMenu();
  const [renaming, setRenaming] = useState(false);
  const setDone = useSetStepDone();
  const move = useMoveStep();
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
  const moveTo = (position: number) => {
    onOutcome(null);
    move.mutate(
      { projectId, stepId: step.id, position },
      {
        onSuccess: () => {
          onOutcome({ ok: true, text: `Moved “${step.text}” to step ${String(position)}.` });
        },
        onError: failed("move"),
      },
    );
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
              moveTo(index);
            },
          },
        ]
      : []),
    ...(index < count - 1
      ? [
          {
            label: "Move down",
            onSelect: () => {
              moveTo(index + 2);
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
    <li className="flex items-center gap-2 rounded-control px-1 hover:bg-wash">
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
