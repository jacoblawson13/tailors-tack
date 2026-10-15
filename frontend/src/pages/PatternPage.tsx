import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { usePattern, usePatternFile, useSaveReadingPosition } from "../api/queries";
import { Button } from "../components/Button";
import { PdfViewer } from "../components/PdfViewer";
import { useRegisterSignOutHandler } from "../components/SignOutGuard";

function readId(raw: string | undefined): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id >= 1 ? id : null;
}

const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

export function PatternPage() {
  const id = readId(useParams().patternId);
  // Keyed by id, so moving to another pattern starts with a clean slate.
  return id === null ? <PatternNotFound /> : <Pattern key={id} id={id} />;
}

function Pattern({ id }: { id: number }) {
  const pattern = usePattern(id);
  const file = usePatternFile(id);
  const navigate = useNavigate();
  const saveReadingPosition = useSaveReadingPosition(id);
  const [currentPage, setCurrentPage] = useState(1);
  const [showExitPrompt, setShowExitPrompt] = useState(false);
  const registerSignOutHandler = useRegisterSignOutHandler();
  const exitActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    registerSignOutHandler((continueSignOut) => {
      exitActionRef.current = continueSignOut;
      setShowExitPrompt(true);
    });

    return () => {
      registerSignOutHandler(null);
    };
  }, [registerSignOutHandler]);

  // Another user's pattern answers 404 too, exactly like one that never existed.
  if (isNotFound(pattern.error) || isNotFound(file.error)) return <PatternNotFound />;

  if (pattern.isPending) {
    return (
      <p role="status" className="text-muted">
        Loading the pattern…
      </p>
    );
  }
  if (pattern.isError) {
    return (
      <LoadError
        message={`We couldn’t load this pattern. ${errorMessage(pattern.error)}`}
        retrying={pattern.isRefetching}
        onRetry={() => void pattern.refetch()}
      />
    );
  }

  return (
    <article aria-labelledby="pattern-heading">
      <button
        type="button"
        className="inline-flex min-h-11 items-center text-thread underline"
        onClick={() => {
          setShowExitPrompt(true);
        }}
      >
        <span aria-hidden="true">←&nbsp;</span>My patterns
      </button>
      <h1 id="pattern-heading" className="mt-2 text-2xl font-semibold">
        {pattern.data.title}
      </h1>
      <p className="text-muted">
        {pattern.data.designer ? `by ${pattern.data.designer}` : "Designer not listed"}
      </p>

      <div className="mt-6">
        {file.isPending ? (
          <p role="status" className="text-muted">
            Downloading the PDF…
          </p>
        ) : file.isError ? (
          <LoadError
            message={`We couldn’t download the PDF. ${errorMessage(file.error)}`}
            retrying={file.isRefetching}
            onRetry={() => void file.refetch()}
          />
        ) : (
          <PdfViewer
            file={file.data}
            patternId={id}
            initialPage={pattern.data.last_viewed_page ?? 1}
            onPageChange={setCurrentPage}
          />
        )}
      </div>
      {showExitPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-place-heading"
            className="w-full max-w-md rounded-md bg-paper p-6 shadow-lg"
          >
            <h2 id="save-place-heading" className="text-xl font-semibold">
              Save your place?
            </h2>

            <p className="mt-2">
              You’re on page {currentPage}. Your place autosaves while you read. Save this page one
              more time before leaving?
            </p>

            {saveReadingPosition.isError && (
              <p role="alert" className="mt-3">
                We couldn’t save your place. {errorMessage(saveReadingPosition.error)}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                disabled={saveReadingPosition.isPending}
                onClick={() => {
                  saveReadingPosition.mutate(currentPage, {
                    onSuccess: () => {
                      const exitAction = exitActionRef.current;
                      exitActionRef.current = null;

                      if (exitAction) {
                        exitAction();
                        return;
                      }

                      void navigate("/patterns");
                    },
                  });
                }}
              >
                {saveReadingPosition.isPending ? "Saving…" : "Save & leave"}
              </Button>

              <Button
                variant="secondary"
                disabled={saveReadingPosition.isPending}
                onClick={() => {
                  const exitAction = exitActionRef.current;
                  exitActionRef.current = null;

                  if (exitAction) {
                    exitAction();
                    return;
                  }

                  void navigate("/patterns");
                }}
              >
                Leave
              </Button>

              <Button
                variant="secondary"
                disabled={saveReadingPosition.isPending}
                onClick={() => {
                  exitActionRef.current = null;
                  setShowExitPrompt(false);
                }}
              >
                Keep reading
              </Button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function LoadError({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="space-y-3">
      <p>{message}</p>
      <Button variant="secondary" disabled={retrying} onClick={onRetry}>
        {retrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
}

function PatternNotFound() {
  return (
    <section aria-labelledby="not-found-heading">
      <h1 id="not-found-heading" className="text-2xl font-semibold">
        Pattern not found
      </h1>
      <p className="mt-2">This pattern isn’t in your library.</p>
      <Link to="/patterns" className="mt-4 inline-block text-thread underline">
        Back to my patterns
      </Link>
    </section>
  );
}
