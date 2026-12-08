import { useId, useRef, useState, type ChangeEvent, type SubmitEvent } from "react";

import { errorMessage, type OwnProject, type ProjectPhoto } from "../api/client";
import {
  useAddProjectPhoto,
  useCompleteProject,
  useDeleteProjectPhoto,
  useProjectPhotos,
  useReopenProject,
  useUpdateProject,
} from "../api/queries";
import { formatDay, formatPrice, parsePrice, priceInput, today } from "../lib/finished";
import type { Outcome } from "../lib/useFolderDrop";
import { Button } from "./Button";
import { ConfirmPanel } from "./ConfirmPanel";
import { Dialog } from "./Dialog";
import { Disclosure } from "./Disclosure";
import { OutcomeLine } from "./Outcome";
import { FieldError, TextField, fieldClasses } from "./TextField";

/** What the folded heading says: where the make stands, and its price once sold. */
export function finishedSummary(project: OwnProject): string {
  const price =
    project.sale_price_cents === null ? "" : ` · Sold for ${formatPrice(project.sale_price_cents)}`;
  return project.is_complete && project.completed_on
    ? `Completed ${formatDay(project.completed_on)}${price}`
    : `In progress${price}`;
}

const PHOTO_TYPES = "image/jpeg,image/png,image/heic,image/heif,.heic,.heif";

/**
 * A project's "Finished" section (Sprint 5 feature 2): the sale price, the day it
 * was finished, photos of the finished make, and Mark complete / Mark in progress.
 * It starts folded, like the checklist, so it never gets in the way of the work.
 * Everything in it is optional; changes save as she makes them.
 */
export function ProjectFinished({ project }: { project: OwnProject }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [completing, setCompleting] = useState(false);
  const reopen = useReopenProject();

  return (
    <Disclosure title="Finished" summary={finishedSummary(project)} className="mt-3">
      <div className="mt-3 flex flex-wrap items-start gap-4">
        <PriceField project={project} onOutcome={setOutcome} />
        {project.is_complete && project.completed_on && (
          <DateField project={project} completedOn={project.completed_on} onOutcome={setOutcome} />
        )}
      </div>

      <Photos projectId={project.id} onOutcome={setOutcome} />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {project.is_complete ? (
          <Button
            variant="secondary"
            disabled={reopen.isPending}
            onClick={() => {
              setOutcome(null);
              reopen.mutate(project.id, {
                onSuccess: () => {
                  setOutcome({ ok: true, text: "Marked in progress." });
                },
                onError: (error) => {
                  setOutcome({ ok: false, text: errorMessage(error) });
                },
              });
            }}
          >
            {reopen.isPending ? "Saving…" : "Mark in progress"}
          </Button>
        ) : (
          <Button
            onClick={() => {
              setOutcome(null);
              setCompleting(true);
            }}
          >
            Mark complete
          </Button>
        )}
        <p className="text-sm text-muted">Everything here is optional. Changes save as you go.</p>
      </div>
      <OutcomeLine outcome={outcome} />

      {completing && (
        <MarkCompleteDialog
          project={project}
          onClose={() => {
            setCompleting(false);
          }}
          onDone={(text) => {
            setCompleting(false);
            setOutcome({ ok: true, text });
          }}
        />
      )}
    </Disclosure>
  );
}

/** A "$" box for the sale price that saves when she leaves it or presses Enter. */
function PriceInput({
  label,
  value,
  onChange,
  onCommit,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  error: string;
  disabled?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="w-44">
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      <div className="relative mt-1">
        <span aria-hidden="true" className="absolute top-1/2 left-3 -translate-y-1/2 text-muted">
          $
        </span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onBlur={onCommit}
          onKeyDown={(event) => {
            if (event.key === "Enter" && onCommit) {
              event.preventDefault();
              onCommit();
            }
          }}
          className={`block min-h-11 pl-7 ${fieldClasses(error || undefined)}`}
        />
      </div>
      {error && <FieldError id={errorId} message={error} />}
    </div>
  );
}

function PriceField({
  project,
  onOutcome,
}: {
  project: OwnProject;
  onOutcome: (outcome: Outcome | null) => void;
}) {
  const update = useUpdateProject();
  const saved = priceInput(project.sale_price_cents);
  const [text, setText] = useState(saved);
  const [error, setError] = useState("");
  // Pick up a price saved elsewhere (the Mark complete window) while she is not editing.
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setText(saved);
  }

  const commit = () => {
    const parsed = parsePrice(text);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    setError("");
    if (parsed.cents === project.sale_price_cents) {
      setText(priceInput(parsed.cents));
      return;
    }
    update.mutate(
      { projectId: project.id, sale_price_cents: parsed.cents },
      {
        onSuccess: () => {
          onOutcome({
            ok: true,
            text:
              parsed.cents === null
                ? "Sale price cleared."
                : `Sale price saved: ${formatPrice(parsed.cents)}.`,
          });
        },
        onError: (failure) => {
          onOutcome({ ok: false, text: errorMessage(failure) });
        },
      },
    );
  };

  return (
    <PriceInput
      label="Sale price"
      value={text}
      onChange={setText}
      onCommit={commit}
      error={error}
    />
  );
}

function DateField({
  project,
  completedOn,
  onOutcome,
}: {
  project: OwnProject;
  completedOn: string;
  onOutcome: (outcome: Outcome | null) => void;
}) {
  const update = useUpdateProject();
  const [error, setError] = useState("");
  return (
    <TextField
      label="Completion date"
      type="date"
      className="w-48"
      defaultValue={completedOn}
      key={completedOn}
      error={error || undefined}
      onBlur={(event) => {
        const day = event.target.value;
        if (!day) {
          setError("Choose the day you finished it.");
          return;
        }
        setError("");
        if (day === completedOn) return;
        update.mutate(
          { projectId: project.id, completed_on: day },
          {
            onSuccess: () => {
              onOutcome({ ok: true, text: `Completion date saved: ${formatDay(day)}.` });
            },
            onError: (failure) => {
              onOutcome({ ok: false, text: errorMessage(failure) });
            },
          },
        );
      }}
    />
  );
}

/** The window Mark complete opens: the day (today unless she changes it) and the price. */
function MarkCompleteDialog({
  project,
  onClose,
  onDone,
}: {
  project: OwnProject;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const complete = useCompleteProject();
  const [day, setDay] = useState(today());
  const [price, setPrice] = useState(priceInput(project.sale_price_cents));
  const [dayError, setDayError] = useState("");
  const [priceError, setPriceError] = useState("");

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parsePrice(price);
    setDayError(day ? "" : "Choose the day you finished it.");
    setPriceError("error" in parsed ? parsed.error : "");
    if (!day || "error" in parsed) return;
    complete.mutate(
      { projectId: project.id, completed_on: day, sale_price_cents: parsed.cents },
      {
        onSuccess: () => {
          onDone(`“${project.name}” is complete.`);
        },
      },
    );
  };

  return (
    <Dialog title={`Mark “${project.name}” complete?`} onClose={onClose} busy={complete.isPending}>
      <form noValidate onSubmit={submit}>
        <p className="text-sm text-muted">
          Check these before you finish. You can change them later.
        </p>
        <div className="mt-4 flex flex-wrap gap-4">
          <TextField
            label="Completion date"
            type="date"
            className="w-48"
            value={day}
            error={dayError || undefined}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setDay(event.target.value);
            }}
          />
          <PriceInput
            label="Sale price (optional)"
            value={price}
            onChange={setPrice}
            error={priceError}
          />
        </div>
        {complete.isError && (
          <p role="alert" className="mt-3 font-medium text-danger">
            <span aria-hidden="true">! </span>
            {errorMessage(complete.error)}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" disabled={complete.isPending}>
            {complete.isPending ? "Saving…" : "Mark complete"}
          </Button>
          <Button variant="secondary" disabled={complete.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Photos of the finished make: a row of thumbnails, each opening full size, with Remove. */
function Photos({
  projectId,
  onOutcome,
}: {
  projectId: number;
  onOutcome: (outcome: Outcome | null) => void;
}) {
  const photos = useProjectPhotos(projectId);
  const add = useAddProjectPhoto(projectId);
  const [adding, setAdding] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const inputId = useId();

  const addFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    onOutcome(null);
    setAdding(files.length);
    let added = 0;
    const failed: string[] = [];
    // One at a time, in the order chosen, so a phone on a slow connection is not swamped.
    for (const file of files) {
      try {
        await add.mutateAsync(file);
        added += 1;
      } catch (error) {
        failed.push(`${file.name}: ${errorMessage(error)}`);
      }
    }
    setAdding(0);
    if (failed.length > 0) onOutcome({ ok: false, text: failed.join(" ") });
    else
      onOutcome({ ok: true, text: `${String(added)} ${added === 1 ? "photo" : "photos"} added.` });
  };

  let body;
  if (photos.isPending) {
    body = (
      <p role="status" className="mt-2 text-muted">
        Loading photos…
      </p>
    );
  } else if (photos.isError) {
    body = (
      <div role="alert" className="mt-2 space-y-2">
        <p>We couldn’t load the photos. {errorMessage(photos.error)}</p>
        <Button
          variant="secondary"
          disabled={photos.isRefetching}
          onClick={() => void photos.refetch()}
        >
          {photos.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  } else {
    body = (
      <ul aria-labelledby={headingId} className="mt-2 flex flex-wrap gap-3">
        {photos.data.map((photo, index) => (
          <PhotoItem
            key={photo.id}
            projectId={projectId}
            photo={photo}
            number={index + 1}
            onOutcome={onOutcome}
          />
        ))}
        <li>
          <label
            htmlFor={inputId}
            className="flex size-24 cursor-pointer flex-col items-center justify-center rounded-card border-2 border-dashed border-field bg-surface p-2 text-center text-sm text-muted hover:bg-wash focus-within:ring-4 focus-within:ring-sky/30"
          >
            <span className="font-semibold text-ink">
              {adding > 0 ? "Adding…" : "+ Add photos"}
            </span>
            <span className="text-xs">JPG, PNG, HEIC</span>
          </label>
          <input
            ref={input}
            id={inputId}
            type="file"
            multiple
            accept={PHOTO_TYPES}
            disabled={adding > 0}
            className="sr-only"
            onChange={(event) => void addFiles(event)}
          />
        </li>
      </ul>
    );
  }

  return (
    <div className="mt-4">
      <h3 id={headingId} className="font-semibold">
        Photos of the finished make
      </h3>
      {adding > 0 && (
        <p role="status" className="mt-1 text-sm text-muted">
          Adding {adding} {adding === 1 ? "photo" : "photos"}…
        </p>
      )}
      {body}
    </div>
  );
}

function PhotoItem({
  projectId,
  photo,
  number,
  onOutcome,
}: {
  projectId: number;
  photo: ProjectPhoto;
  number: number;
  onOutcome: (outcome: Outcome | null) => void;
}) {
  const remove = useDeleteProjectPhoto(projectId);
  const [confirming, setConfirming] = useState(false);
  const label = `Photo ${String(number)}`;
  return (
    <li className="flex flex-col items-start">
      <a
        href={photo.image_url}
        target="_blank"
        rel="noreferrer"
        className="block size-24 overflow-hidden rounded-card border border-line bg-wash focus-visible:ring-4 focus-visible:ring-sky/30"
      >
        <img
          src={photo.image_url}
          alt={`${label} of the finished make (opens full size)`}
          loading="lazy"
          className="size-full object-cover"
        />
      </a>
      <button
        type="button"
        className="mt-1 min-h-11 rounded-control px-2 text-sm font-semibold text-danger hover:bg-wash"
        aria-label={`Remove ${label.toLowerCase()}`}
        onClick={() => {
          setConfirming(true);
        }}
      >
        Remove
      </button>
      {confirming && (
        <ConfirmPanel
          message={`Remove ${label.toLowerCase()} for good?`}
          confirmLabel="Remove photo"
          pendingLabel="Removing…"
          isPending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onCancel={() => {
            setConfirming(false);
          }}
          onConfirm={() => {
            remove.mutate(photo.id, {
              onSuccess: () => {
                onOutcome({ ok: true, text: `${label} removed.` });
              },
            });
          }}
        />
      )}
    </li>
  );
}
