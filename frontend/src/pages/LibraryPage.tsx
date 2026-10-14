import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { errorMessage, type Pattern } from "../api/client";
import { useDeletePattern, usePatterns } from "../api/queries";
import { Button } from "../components/Button";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { Pagination, readPage } from "../components/Pagination";
import { formatDate, formatFileSize } from "../lib/format";

export interface AddedState {
  added?: string;
}

export function LibraryPage() {
  const [params] = useSearchParams();
  const page = readPage(params);
  const location = useLocation();
  const added = (location.state as AddedState | null)?.added;
  const { data, isPending, isError, error, refetch, isRefetching } = usePatterns(page);
  const [deletedTitle, setDeletedTitle] = useState<string | null>(null);
  const deletedRef = useRef<HTMLParagraphElement>(null);

  // The deleted pattern's row is gone, so focus moves to the message about it.
  useEffect(() => {
    if (deletedTitle) deletedRef.current?.focus();
  }, [deletedTitle]);

  return (
    <section aria-labelledby="library-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="library-heading" className="text-2xl font-semibold">
          My patterns
        </h1>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/patterns/deleted" className="text-thread underline underline-offset-4">
            Recently Deleted
          </Link>
          <Link
            to="/patterns/new"
            className="inline-flex min-h-11 items-center rounded-md bg-thread px-5 font-medium text-white"
          >
            Add pattern
          </Link>
        </div>
      </div>

      {added && !deletedTitle && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>Added “{added}” to your library.
        </p>
      )}

      {deletedTitle && (
        <p
          ref={deletedRef}
          tabIndex={-1}
          role="status"
          className="mt-4 rounded-md border border-ink/20 bg-white p-3"
        >
          <span aria-hidden="true">✓ </span>Moved “{deletedTitle}” to{" "}
          <Link to="/patterns/deleted" className="text-thread underline">
            Recently Deleted
          </Link>
          . You can restore it for 30 days.
        </p>
      )}

      <div className="mt-6">
        {isPending ? (
          <p role="status" className="text-muted">
            Loading your patterns…
          </p>
        ) : isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load your patterns. {errorMessage(error)}</p>
            <Button variant="secondary" disabled={isRefetching} onClick={() => void refetch()}>
              {isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="rounded-lg border border-dashed border-ink/30 p-8 text-center">
            <h2 className="text-lg font-semibold">No patterns yet</h2>
            <p className="mt-2 text-muted">Upload a PDF pattern and it will appear here.</p>
            <Link to="/patterns/new" className="mt-4 inline-block text-thread underline">
              Add your first pattern
            </Link>
          </div>
        ) : data.items.length === 0 ? (
          <p>
            There are no patterns on page {page}.{" "}
            <Link to="/patterns" className="text-thread underline">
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
                <PatternRow key={pattern.id} pattern={pattern} onDeleted={setDeletedTitle} />
              ))}
            </ul>
            <Pagination path="/patterns" page={page} total={data.total} />
          </>
        )}
      </div>
    </section>
  );
}

function PatternRow({
  pattern,
  onDeleted,
}: {
  pattern: Pattern;
  onDeleted: (title: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const remove = useDeletePattern();
  const deleteButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // After Cancel, focus goes back to the Delete button that opened the question.
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      deleteButton.current?.focus();
    }
  }, [confirming]);

  const cancel = () => {
    returnFocus.current = true;
    setConfirming(false);
    remove.reset();
  };

  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            <Link
              to={`/patterns/${String(pattern.id)}`}
              className="text-thread underline underline-offset-4"
            >
              {pattern.title}
            </Link>
          </h2>
          <p className="text-muted">
            {pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
          </p>
          {pattern.designer_tags.length > 0 && (
            <ul aria-label="Designer Tags" className="mt-2 flex flex-wrap gap-2">
              {pattern.designer_tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-thread/40 px-2 py-1 text-sm text-thread"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          {pattern.designer_tags.length === 0 && (
            <p className="mt-2 text-sm text-muted">No Designer Tags</p>
          )}
          <p className="mt-1 text-sm text-muted">
            {formatFileSize(pattern.file_size_bytes)} · Added {formatDate(pattern.created_at)}
          </p>
        </div>
        {!confirming && (
          <Button
            ref={deleteButton}
            variant="secondary"
            aria-label={`Delete ${pattern.title}`}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete
          </Button>
        )}
      </div>
      {confirming && (
        <ConfirmPanel
          message={`Move “${pattern.title}” to Recently Deleted? Its clips go with it. You can restore it for 30 days.`}
          confirmLabel="Delete pattern"
          pendingLabel="Deleting…"
          isPending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => {
            remove.mutate(pattern.id, {
              onSuccess: () => {
                onDeleted(pattern.title);
              },
            });
          }}
          onCancel={cancel}
        />
      )}
    </li>
  );
}
