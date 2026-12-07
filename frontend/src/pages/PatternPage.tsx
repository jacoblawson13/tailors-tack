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
  useCurrentUser,
  useDesignerTags,
  useUpdateDesignerTags,
  usePattern,
  usePatternFile,
  useProjects,
  useSaveReadingPosition,
} from "../api/queries";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { clearOpenAtStart, markOpenAtStart, shouldOpenAtStart } from "../lib/readerExit";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { PdfViewer } from "../components/PdfViewer";
import { PrintDialog } from "../components/PrintDialog";
import { ProjectSizeBar } from "../components/ProjectSizeBar";
import { useRegisterSignOutHandler } from "../components/SignOutGuard";
import { useOfflineDownloads } from "../api/useOfflineDownloads";
import { OfflineBadge } from "../components/OfflineBadge";
import { useSelectedProjectId } from "../lib/useSelectedProject";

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
  const { data: user } = useCurrentUser();
  const ownerId = user?.id;
  const pattern = usePattern(id);
  const file = usePatternFile(id);
  const downloads = useOfflineDownloads();
  const offline = downloads.fileStatus(id);
  const offlineToggle = downloads.menuItem("file", id);
  const navigate = useNavigate();
  // Opened under a project (`?project=`), the way back goes to that project.
  const [selectedProjectId] = useSelectedProjectId();
  const projects = useProjects(id);
  const backProject =
    projects.data?.items.find((project) => project.id === selectedProjectId) ?? null;
  const saveReadingPosition = useSaveReadingPosition(id);
  const savePosition = saveReadingPosition.mutate;
  // The page she is on, once the viewer has reported it. Persist on sign-out,
  // after explicit confirmation on other navigation, and on browser close.
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const registerSignOutHandler = useRegisterSignOutHandler();
  const signOutSaveInFlight = useRef(false);
  // A deliberate Save or Leave must not be overwritten by a pagehide request.
  const explicitExitPending = useRef(false);
  const [savingOnSignOut, setSavingOnSignOut] = useState(false);
  const [signOutSaveError, setSignOutSaveError] = useState<string | null>(null);
  // Set only after an ordinary navigation is confirmed.
  const leavingRef = useRef(false);
  const viewerShown = pattern.isSuccess && file.isSuccess;
  const savedPage = shouldOpenAtStart(ownerId, id) ? 1 : (pattern.data?.last_viewed_page ?? 1);
  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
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
          clearOpenAtStart(ownerId, id);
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
  }, [registerSignOutHandler, viewerShown, pageShown, savePosition, ownerId, id]);

  function leave() {
    if (blocker.state === "blocked") blocker.proceed();
  }

  function saveAndLeave() {
    explicitExitPending.current = true;
    saveReadingPosition.mutate(pageShown, {
      onSuccess: () => {
        clearOpenAtStart(ownerId, id);
        leave();
      },
      onError: () => {
        explicitExitPending.current = false;
      },
    });
  }

  function discardAndLeave() {
    if (!online) {
      // Offline copies can reopen without a network, so keep this choice locally.
      markOpenAtStart(ownerId, id);
      leave();
      return;
    }
    // Explicit Leave means start from the beginning next time, even if a
    // previous session had saved page 2 or 3. Wait for the reset to succeed.
    explicitExitPending.current = true;
    saveReadingPosition.mutate(1, {
      onSuccess: () => {
        clearOpenAtStart(ownerId, id);
        leave();
      },
      onError: () => {
        explicitExitPending.current = false;
      },
    });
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
      if (!explicitExitPending.current) saveReadingPositionForBrowserExit(id, pageShown);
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
        // The project's own tab shares its name, so say where this one goes.
        aria-label={backProject ? `Back to ${backProject.name}` : undefined}
        onClick={() => {
          // A file in a pattern folder goes back inside that folder (Sprint 5).
          const folder = pattern.data.group_id;
          void navigate(
            backProject
              ? `/projects/${String(backProject.id)}${folder ? `?folder=${String(folder)}` : ""}`
              : folder
                ? `/patterns?folder=${String(folder)}`
                : "/patterns",
          );
        }}
      >
        <span aria-hidden="true">←&nbsp;</span>
        {backProject ? backProject.name : (pattern.data.group_name ?? "Pattern Library")}
      </button>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 id="pattern-heading" className="text-2xl font-semibold break-words">
              {pattern.data.title}
            </h1>
            <OfflineBadge status={offline} />
          </div>
          <p className="flex flex-wrap items-center gap-x-2 text-muted">
            <KindBadge kind={pattern.data.kind} kindName={pattern.data.kind_name} />
            {pattern.data.designer ? `by ${pattern.data.designer}` : "Designer not listed"}
          </p>
          <ProjectSizeBar patternId={id} title={pattern.data.title} />
        </div>
        <div className="flex flex-wrap gap-2">
          {offlineToggle && (
            <Button variant="secondary" onClick={offlineToggle.onSelect}>
              {offlineToggle.label}
            </Button>
          )}
          {/* A file kept by a downloaded project has no button of its own, so say why. */}
          {offline.inChosenProject && !offline.chosen && (
            <p className="inline-flex min-h-11 items-center rounded-control border border-line bg-wash px-3 text-sm font-semibold text-ink">
              Project is available offline
            </p>
          )}
          {online && (
            <>
              <Button
                variant="secondary"
                disabled={!file.isSuccess}
                onClick={() => {
                  setPrinting(true);
                }}
              >
                Print
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setDetailsSaved("");
                  setEditing(true);
                }}
              >
                Edit details
              </Button>
            </>
          )}
        </div>
      </div>
      <p
        ref={detailsSavedRef}
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm font-medium empty:hidden"
      >
        {detailsSaved}
      </p>
      {printing && (
        <PrintDialog
          patternId={id}
          title={pattern.data.title}
          onClose={() => {
            setPrinting(false);
          }}
        />
      )}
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
      {online && typeof indexedDB === "undefined" && (
        <p role="note" className="mt-2 text-sm text-muted">
          This browser can’t keep files for offline reading.
        </p>
      )}
      {online && (
        <div className="min-w-0 xl:max-w-[50%]">
          <DesignerTagsEditor pattern={pattern.data} />
        </div>
      )}
      <div className="mt-4">
        {file.isPending ? (
          <p role="status" className="text-muted">
            Downloading the file…
          </p>
        ) : file.isError ? (
          <LoadError
            message={`We couldn’t download the file. ${errorMessage(file.error)}`}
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
        <Dialog title="Save your place?" onClose={keepReading} busy={saveReadingPosition.isPending}>
          <div className="mt-4 flex items-start gap-3 rounded-2xl border border-sky/35 bg-wash/70 p-4">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm"
            >
              ↗
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-ink">Reading page {pageShown}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                {online
                  ? "Save & leave to reopen on this page. Choose Leave to start from page 1 next time."
                  : "You’re offline. Leaving will reopen this file at page 1 on this device."}
              </p>
            </div>
          </div>

          {saveReadingPosition.isError && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-danger"
            >
              We couldn’t update your reading position. {errorMessage(saveReadingPosition.error)}
            </p>
          )}

          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {online && (
              <Button disabled={saveReadingPosition.isPending} onClick={saveAndLeave}>
                {saveReadingPosition.isPending ? "Saving…" : "Save & leave"}
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={saveReadingPosition.isPending}
              onClick={discardAndLeave}
            >
              Leave
            </Button>
            <Button
              variant="secondary"
              disabled={saveReadingPosition.isPending}
              onClick={keepReading}
              className="sm:ml-auto !border-transparent"
            >
              Keep reading
            </Button>
          </div>
        </Dialog>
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
      className="mt-3 min-w-0"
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
