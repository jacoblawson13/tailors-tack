import { useCallback, useEffect, useRef, useState } from "react";
import { type BlockerFunction, Link, useBlocker, useNavigate, useParams } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { usePattern, usePatternFile, useSaveReadingPosition } from "../api/queries";
import { Button } from "../components/Button";
import { PdfViewer } from "../components/PdfViewer";
import { useRegisterSignOutHandler } from "../components/SignOutGuard";
import { forgetUnsavedPage, readUnsavedPage, rememberUnsavedPage } from "../lib/unsavedPage";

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
  // The page she is on, once the viewer has reported it. Her place is saved only when
  // she says so in the prompt below, never while she reads.
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const registerSignOutHandler = useRegisterSignOutHandler();
  const exitActionRef = useRef<(() => void) | null>(null);
  // Set once she has answered the prompt by leaving, so signing out is not asked twice.
  const leavingRef = useRef(false);
  const viewerShown = pattern.isSuccess && file.isSuccess;

  // Every way out of the pattern asks first: the header's links, the back link, and the
  // browser's own back and forward buttons. Moving within the pattern's URL does not.
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      viewerShown && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname,
    [viewerShown],
  );
  const blocker = useBlocker(shouldBlock);
  const showExitPrompt = blocker.state === "blocked" || signingOut;

  useEffect(() => {
    registerSignOutHandler((continueSignOut) => {
      exitActionRef.current = continueSignOut;
      setSigningOut(true);
    });

    return () => {
      registerSignOutHandler(null);
    };
  }, [registerSignOutHandler]);

  function leave() {
    // She has answered for this visit, so there is nothing to offer next time.
    forgetUnsavedPage(id);
    if (blocker.state === "blocked") {
      blocker.proceed();
      return;
    }
    const exitAction = exitActionRef.current;
    exitActionRef.current = null;
    setSigningOut(false);
    leavingRef.current = true;
    exitAction?.();
  }

  function keepReading() {
    if (blocker.state === "blocked") blocker.reset();
    exitActionRef.current = null;
    setSigningOut(false);
  }

  const savedPage = pattern.data?.last_viewed_page ?? 1;
  const pageShown = currentPage ?? savedPage;

  // The page she was on when the app last closed without her saving. Asked about before
  // the pages open, so she starts on whichever page she picks.
  const [unsavedPage, setUnsavedPage] = useState(() => readUnsavedPage(id));
  const askToResume = pattern.isSuccess && unsavedPage !== null && unsavedPage !== savedPage;
  const viewerOpen = viewerShown && !askToResume;

  function answerResume(page: number) {
    forgetUnsavedPage(id);
    setUnsavedPage(null);
    setCurrentPage(page);
  }

  // Closing the tab, quitting the browser or reloading never shows the prompt above:
  // browsers don't allow it. So the page she is on is kept on this device as she goes,
  // and offered the next time she opens the pattern here.
  useEffect(() => {
    if (!viewerOpen) return;

    const remember = () => {
      if (pageShown === savedPage) forgetUnsavedPage(id);
      else rememberUnsavedPage(id, pageShown);
    };
    // Safari on the iPad may close a backgrounded tab without any later event.
    const rememberWhenHidden = () => {
      if (document.visibilityState === "hidden") remember();
    };

    window.addEventListener("pagehide", remember);
    document.addEventListener("visibilitychange", rememberWhenHidden);
    return () => {
      window.removeEventListener("pagehide", remember);
      document.removeEventListener("visibilitychange", rememberWhenHidden);
    };
  }, [id, viewerOpen, pageShown, savedPage]);

  // On a computer the browser can at least ask its own "Leave site?" question when her
  // place is not saved. It cannot save, and iPad and iPhone Safari never show it.
  const unsaved = viewerOpen && pageShown !== savedPage;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [unsaved]);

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
          void navigate("/patterns");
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
        ) : askToResume ? null : (
          <PdfViewer
            file={file.data}
            patternId={id}
            // Switching to Clips and back reopens the pages; keep her where she was.
            initialPage={pageShown}
            onPageChange={setCurrentPage}
          />
        )}
      </div>
      {askToResume && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-heading"
            className="w-full max-w-md rounded-md bg-paper p-6 shadow-lg"
          >
            <h2 id="resume-heading" className="text-xl font-semibold">
              Pick up where you left off?
            </h2>

            <p className="mt-2">
              You were on page {unsavedPage} when the app closed, but that page wasn’t saved. Your
              saved page is {savedPage}.
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  answerResume(unsavedPage);
                }}
              >
                Go to page {unsavedPage}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  answerResume(savedPage);
                }}
              >
                Stay on page {savedPage}
              </Button>
            </div>
          </div>
        </div>
      )}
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
              You’re on page {pageShown}. Save this page so the pattern opens here next time?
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
                  saveReadingPosition.mutate(pageShown, { onSuccess: leave });
                }}
              >
                {saveReadingPosition.isPending ? "Saving…" : "Save & leave"}
              </Button>

              <Button variant="secondary" disabled={saveReadingPosition.isPending} onClick={leave}>
                Leave
              </Button>

              <Button
                variant="secondary"
                disabled={saveReadingPosition.isPending}
                onClick={keepReading}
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
