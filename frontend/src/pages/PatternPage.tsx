import { Alert } from "../components/Alert";
import { DesignerTagsField } from "../components/DesignerTagsField";
import { Disclosure } from "../components/Disclosure";
import { EditPatternDialog } from "../components/EditPatternDialog";
import { KindBadge } from "../components/KindBadge";
import { useCallback, useEffect, useRef, useState } from "react";
import { type BlockerFunction, Link, useBlocker, useNavigate, useParams } from "react-router";

import { ApiError, errorMessage, type Pattern as PatternData } from "../api/client";
import {
  saveReadingPositionForBrowserExit,
  useDesignerTags,
  useOfflineCopy,
  useUpdateDesignerTags,
  usePattern,
  usePatternFile,
  useSaveReadingPosition,
} from "../api/queries";
import { Button } from "../components/Button";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { PdfViewer } from "../components/PdfViewer";
import { ProjectsPanel } from "../components/ProjectsPanel";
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
  const online = useOnlineStatus();
  const pattern = usePattern(id);
  const file = usePatternFile(id);
  const offlineCopy = useOfflineCopy(id, pattern.data, file.data);
  const navigate = useNavigate();
  const saveReadingPosition = useSaveReadingPosition(id);
  const savePosition = saveReadingPosition.mutate;
  // The page she is on, once the viewer has reported it. Persist on sign-out,
  // after explicit confirmation on other navigation, and on browser close.
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const registerSignOutHandler = useRegisterSignOutHandler();
  const signOutSaveInFlight = useRef(false);
  const [savingOnSignOut, setSavingOnSignOut] = useState(false);
  const [signOutSaveError, setSignOutSaveError] = useState<string | null>(null);
  // Set only after an ordinary navigation is confirmed.
  const leavingRef = useRef(false);
  const viewerShown = pattern.isSuccess && file.isSuccess;
  const savedPage = pattern.data?.last_viewed_page ?? 1;
  const [editing, setEditing] = useState(false);
  const [detailsSaved, setDetailsSaved] = useState("");
  const detailsSavedRef = useRef<HTMLParagraphElement>(null);
  // The window has closed, so focus moves to the line saying what was saved.
  useEffect(() => {
    if (detailsSaved) detailsSavedRef.current?.focus();
  }, [detailsSaved]);
  const pageShown = currentPage ?? savedPage;

  // Every way out of the pattern asks first: the header's links, the back link, and the
  // browser's own back and forward buttons. Moving within the pattern's URL does not.
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      viewerShown &&
      !leavingRef.current &&
      nextLocation.pathname !== "/sign-in" &&
      currentLocation.pathname !== nextLocation.pathname,
    [viewerShown],
  );
  const blocker = useBlocker(shouldBlock);
  // Signing out is not an ordinary navigation: always persist the reader's page
  // before ending the session. If the server refuses the save, stay signed in.
  useEffect(() => {
    registerSignOutHandler((continueSignOut) => {
      if (!viewerShown) {
        continueSignOut();
        return;
      }
      if (signOutSaveInFlight.current) return;
      signOutSaveInFlight.current = true;
      setSavingOnSignOut(true);
      setSignOutSaveError(null);
      savePosition(pageShown, {
        onSuccess: () => {
          signOutSaveInFlight.current = false;
          setSavingOnSignOut(false);
          continueSignOut();
        },
        onError: (error: unknown) => {
          signOutSaveInFlight.current = false;
          setSavingOnSignOut(false);
          setSignOutSaveError(
            `Couldn’t sign out because your reading position was not saved. ${errorMessage(error)} Try signing out again.`,
          );
        },
      });
    });
    return () => {
      registerSignOutHandler(null);
    };
  }, [registerSignOutHandler, viewerShown, pageShown, savePosition]);

  function leave() {
    if (blocker.state === "blocked") blocker.proceed();
  }

  function keepReading() {
    if (blocker.state === "blocked") blocker.reset();
  }

  // React Router can ask before in-app navigation, but Safari cannot show our custom
  // prompt when the tab reloads, closes, or the app is backgrounded. Save the current
  // page at those browser lifecycle boundaries instead. This is deliberately not an
  // autosave on every scroll: browsing ahead while the pattern stays open changes
  // nothing on the server.
  useEffect(() => {
    if (!viewerShown) return;

    const saveForBrowserExit = () => {
      saveReadingPositionForBrowserExit(id, pageShown);
    };
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") saveForBrowserExit();
    };

    window.addEventListener("pagehide", saveForBrowserExit);
    document.addEventListener("visibilitychange", saveWhenHidden);

    return () => {
      window.removeEventListener("pagehide", saveForBrowserExit);
      document.removeEventListener("visibilitychange", saveWhenHidden);
    };
  }, [id, pageShown, viewerShown]);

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
        <span aria-hidden="true">←&nbsp;</span>My library
      </button>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="pattern-heading" className="text-2xl font-semibold break-words">
            {pattern.data.title}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 text-muted">
            <KindBadge kind={pattern.data.kind} kindName={pattern.data.kind_name} />
            {pattern.data.designer ? `by ${pattern.data.designer}` : "Designer not listed"}
          </p>
        </div>
        {online && (
          <Button
            variant="secondary"
            onClick={() => {
              setDetailsSaved("");
              setEditing(true);
            }}
          >
            Edit details
          </Button>
        )}
      </div>
      <p
        ref={detailsSavedRef}
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm font-medium empty:hidden"
      >
        {detailsSaved}
      </p>
      {editing && (
        <EditPatternDialog
          pattern={pattern.data}
          onClose={() => {
            setEditing(false);
          }}
          onSaved={(text) => {
            setEditing(false);
            setDetailsSaved(text);
          }}
        />
      )}

      {savingOnSignOut && (
        <p role="status" className="mt-2 text-sm text-muted">
          Saving your reading position before signing out…
        </p>
      )}
      {signOutSaveError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {signOutSaveError}
        </p>
      )}
      {offlineCopy.isSuccess && (
        <p role="status" className="mt-2 text-sm text-muted">
          Saved on this device for offline reading.
        </p>
      )}
      {online && typeof indexedDB === "undefined" && (
        <p role="note" aria-live="polite" className="mt-2 text-sm text-muted">
          Offline saving is unavailable in this browser. This pattern will not be available to
          reopen offline.
        </p>
      )}
      {offlineCopy.isError && online && (
        <p role="alert" className="mt-2 text-sm text-muted">
          Could not save this pattern for offline reading. It remains readable while open.
        </p>
      )}
      {online && <DesignerTagsEditor pattern={pattern.data} />}
      <ProjectsPanel patternId={id} title={pattern.data.title} />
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
            // Switching to Clips and back reopens the pages; keep her where she was.
            initialPage={pageShown}
            onPageChange={setCurrentPage}
          />
        )}
      </div>
      {blocker.state === "blocked" && (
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
              {online && (
                <Button
                  disabled={saveReadingPosition.isPending}
                  onClick={() => {
                    saveReadingPosition.mutate(pageShown, { onSuccess: leave });
                  }}
                >
                  {saveReadingPosition.isPending ? "Saving…" : "Save & leave"}
                </Button>
              )}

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

function DesignerTagsEditor({ pattern }: { pattern: PatternData }) {
  const updateTags = useUpdateDesignerTags(pattern.id);
  const savedTags = useDesignerTags();
  const [designerTags, setDesignerTags] = useState(() => [...pattern.designer_tags]);
  const [saved, setSaved] = useState(false);

  return (
    <Disclosure
      title="Designer Tags"
      storageKey="tailors-tack:pattern-designer-tags-open"
      defaultOpen
      className="mt-4 max-w-4xl"
      summary={pattern.designer_tags.length > 0 ? pattern.designer_tags.join(", ") : "None yet"}
    >
      <div className="mt-3 max-w-2xl space-y-3">
        <DesignerTagsField
          value={designerTags}
          savedTags={savedTags.data?.items.map(({ tag }) => tag)}
          disabled={updateTags.isPending}
          onChange={(tags) => {
            setDesignerTags(tags);
            setSaved(false);
            updateTags.reset();
          }}
        />
        {savedTags.isError && (
          <Alert>
            <span>We couldn’t load your saved Designer Tags. {errorMessage(savedTags.error)}</span>{" "}
            <Button
              type="button"
              variant="secondary"
              disabled={savedTags.isRefetching}
              onClick={() => void savedTags.refetch()}
            >
              {savedTags.isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </Alert>
        )}
        {updateTags.isError && <Alert>{errorMessage(updateTags.error)}</Alert>}
        {saved && (
          <p role="status" className="text-sm">
            Designer Tags saved.
          </p>
        )}
        <Button
          type="button"
          disabled={updateTags.isPending}
          onClick={() => {
            updateTags.mutate(designerTags, {
              onSuccess: () => {
                setSaved(true);
              },
            });
          }}
        >
          {updateTags.isPending ? "Saving…" : "Save Designer Tags"}
        </Button>
      </div>
    </Disclosure>
  );
}
