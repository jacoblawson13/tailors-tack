import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { ApiError, errorMessage, type Pattern } from "../api/client";
import { useDeletedPatterns, useDeletePatternForever, useRestorePattern } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { DeletedProjects } from "../components/DeletedProjects";
import { Pagination, readPage } from "../components/Pagination";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { formatDate, formatDaysLeft } from "../lib/format";
import { validateTitle } from "../lib/validation";

/** What happened to the last pattern she acted on, announced at the top of the page. */
type Outcome = { kind: "restored"; pattern: Pattern } | { kind: "deleted"; title: string };

export function RecentlyDeletedPage() {
  const [params] = useSearchParams();
  const page = readPage(params);
  const { data, isPending, isError, error, refetch, isRefetching } = useDeletedPatterns(page);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const outcomeRef = useRef<HTMLParagraphElement>(null);

  // The pattern's row is gone, so focus moves to the message about it.
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);

  return (
    <section aria-labelledby="deleted-heading">
      <Link to="/patterns" className="text-thread underline underline-offset-4">
        Back to my patterns
      </Link>
      <h1 id="deleted-heading" className="mt-4 text-2xl font-semibold">
        Recently Deleted
      </h1>
      <p className="mt-2 text-muted">
        Deleted patterns stay here for 30 days with their clips. After that they are deleted
        forever.
      </p>

      {outcome && (
        <p
          ref={outcomeRef}
          tabIndex={-1}
          role="status"
          className="mt-4 rounded-md border border-ink/20 bg-white p-3"
        >
          <span aria-hidden="true">✓ </span>
          {outcome.kind === "restored" ? (
            <>
              Restored{" "}
              <Link
                to={`/patterns/${String(outcome.pattern.id)}`}
                className="text-thread underline"
              >
                “{outcome.pattern.title}”
              </Link>{" "}
              to your library.
            </>
          ) : (
            <>Deleted “{outcome.title}” forever.</>
          )}
        </p>
      )}

      <div className="mt-6">
        {isPending ? (
          <p role="status" className="text-muted">
            Loading Recently Deleted…
          </p>
        ) : isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load Recently Deleted. {errorMessage(error)}</p>
            <Button variant="secondary" disabled={isRefetching} onClick={() => void refetch()}>
              {isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="rounded-lg border border-dashed border-ink/30 p-8 text-center">
            <h2 className="text-lg font-semibold">Nothing in Recently Deleted</h2>
            <p className="mt-2 text-muted">Patterns you delete wait here for 30 days.</p>
          </div>
        ) : data.items.length === 0 ? (
          <p>
            There are no patterns on page {page}.{" "}
            <Link to="/patterns/deleted" className="text-thread underline">
              Go to the first page
            </Link>
          </p>
        ) : (
          <>
            <p className="text-muted">
              {data.total} {data.total === 1 ? "pattern" : "patterns"}
            </p>
            <ul className="mt-3 divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
              {data.items.map((pattern) => (
                <DeletedRow key={pattern.id} pattern={pattern} onDone={setOutcome} />
              ))}
            </ul>
            <Pagination path="/patterns/deleted" page={page} total={data.total} />
          </>
        )}
      </div>
      <DeletedProjects />
    </section>
  );
}

type Step = "idle" | "confirm-forever" | "new-title";

function DeletedRow({ pattern, onDone }: { pattern: Pattern; onDone: (outcome: Outcome) => void }) {
  const [step, setStep] = useState<Step>("idle");
  const restore = useRestorePattern();
  const forever = useDeletePatternForever();
  const foreverButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // After Cancel, focus goes back to the button that opened the question.
  useEffect(() => {
    if (step === "idle" && returnFocus.current) {
      returnFocus.current = false;
      foreverButton.current?.focus();
    }
  }, [step]);

  const cancel = () => {
    returnFocus.current = true;
    setStep("idle");
    restore.reset();
    forever.reset();
  };

  const restoreAs = (title?: string) => {
    restore.mutate(
      { patternId: pattern.id, ...(title === undefined ? {} : { title }) },
      {
        onSuccess: (restored) => {
          onDone({ kind: "restored", pattern: restored });
        },
        onError: (error) => {
          // Its title was used again while it was deleted: ask for a new one. The form
          // explains why, so this first refusal is not also shown as a field error.
          if (step === "idle" && error instanceof ApiError && error.code === "duplicate_title") {
            restore.reset();
            setStep("new-title");
          }
        },
      },
    );
  };

  const restoreError =
    restore.isError &&
    !(restore.error instanceof ApiError && restore.error.code === "duplicate_title")
      ? errorMessage(restore.error)
      : undefined;

  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{pattern.title}</h2>
          <p className="text-muted">
            {pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
          </p>
          {pattern.deleted_at && pattern.purge_at && (
            <p className="mt-1 text-sm text-muted">
              Deleted {formatDate(pattern.deleted_at)} · {formatDaysLeft(pattern.purge_at)}
            </p>
          )}
        </div>
        {step === "idle" && (
          <div className="flex flex-wrap gap-2">
            <Button
              aria-label={`Restore ${pattern.title}`}
              disabled={restore.isPending}
              onClick={() => {
                restoreAs();
              }}
            >
              {restore.isPending ? "Restoring…" : "Restore"}
            </Button>
            <Button
              ref={foreverButton}
              variant="secondary"
              aria-label={`Delete ${pattern.title} forever`}
              disabled={restore.isPending}
              onClick={() => {
                setStep("confirm-forever");
              }}
            >
              Delete forever
            </Button>
          </div>
        )}
      </div>

      {step === "idle" && restoreError && (
        <div className="mt-3">
          <Alert>{restoreError}</Alert>
        </div>
      )}

      {step === "confirm-forever" && (
        <ConfirmPanel
          message={`Delete “${pattern.title}” forever? Its file and clips will be gone, and this can’t be undone.`}
          confirmLabel="Delete forever"
          pendingLabel="Deleting…"
          isPending={forever.isPending}
          error={forever.isError ? errorMessage(forever.error) : undefined}
          onConfirm={() => {
            forever.mutate(pattern.id, {
              onSuccess: () => {
                onDone({ kind: "deleted", title: pattern.title });
              },
            });
          }}
          onCancel={cancel}
        />
      )}

      {step === "new-title" && (
        <NewTitleForm
          pattern={pattern}
          isPending={restore.isPending}
          serverError={restore.isError ? errorMessage(restore.error) : undefined}
          onSubmit={restoreAs}
          onCancel={cancel}
        />
      )}
    </li>
  );
}

/** Restore under a new title, for when another pattern in her library now has its name. */
function NewTitleForm({
  pattern,
  isPending,
  serverError,
  onSubmit,
  onCancel,
}: {
  pattern: Pattern;
  isPending: boolean;
  serverError: string | undefined;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(pattern.title);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  // A title the server refused shows on the field until she tries again.
  const shownError = fieldError ?? serverError;

  useEffect(() => {
    formRef.current?.querySelector("input")?.focus();
  }, []);

  useEffect(() => {
    if (serverError) formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [serverError]);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const problem = validateTitle(title);
    setFieldError(problem);
    if (problem) {
      focusFirstInvalid();
      return;
    }
    onSubmit(title.trim());
  };

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={submit}
      aria-label={`Restore ${pattern.title} with a new title`}
      className="mt-3 space-y-3 rounded-md border border-ink/20 bg-paper p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isPending) onCancel();
      }}
    >
      <p>
        You already have a pattern called “{pattern.title}”. Give this one a new title to restore
        it.
      </p>
      <TextField
        label="New title"
        value={title}
        error={shownError}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Restoring…" : "Restore"}
        </Button>
        <Button type="button" variant="secondary" disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
