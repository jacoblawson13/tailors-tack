import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { errorMessage, type Pattern } from "../api/client";
import { useDeletePattern, usePatterns } from "../api/queries";
import { ActionMenu, MenuButton, useActionMenu } from "../components/ActionMenu";
import { AssignProjectsDialog } from "../components/AssignProjectsDialog";
import { Button } from "../components/Button";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { Pagination, readPage } from "../components/Pagination";
import { KindBadge } from "../components/KindBadge";
import { PatternPreview } from "../components/PatternPreview";
import { LibraryClips } from "../components/LibraryClips";
import { formatDate, formatFileSize } from "../lib/format";
import { printFile } from "../lib/printFile";
import { useOnlineStatus } from "../lib/useOnlineStatus";

export interface AddedState {
  added?: string;
  /** Projects the new pattern was filed under from the upload form. */
  filedUnder?: number[];
  /** Projects it could not be filed under, each with the reason. */
  notFiled?: string[];
  /** The parts a "Split file" upload became, in place of `added`. */
  addedParts?: string[];
  /** A "Split file" upload kept the whole file too. */
  keptOriginal?: boolean;
  /** Why a "Split file" upload stayed whole. */
  notSplit?: string;
}

export function LibraryPage() {
  const online = useOnlineStatus();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const tag = params.get("tag") ?? "";
  const clipsView = params.get("view") === "clips";
  const page = readPage(params);
  const location = useLocation();
  const addedState = location.state as AddedState | null;
  const added = addedState?.added;
  const filedCount = addedState?.filedUnder?.length ?? 0;
  const notFiled = addedState?.notFiled ?? [];
  const addedParts = addedState?.addedParts ?? [];
  const notSplit = addedState?.notSplit;
  const { data, isPending, isError, error, refetch, isRefetching } = usePatterns(page, q);
  const [deletedTitle, setDeletedTitle] = useState<string | null>(null);
  const deletedRef = useRef<HTMLParagraphElement>(null);
  const [assigned, setAssigned] = useState("");

  // The deleted pattern's row is gone, so focus moves to the message about it.
  useEffect(() => {
    if (deletedTitle) deletedRef.current?.focus();
  }, [deletedTitle]);

  return (
    <section aria-labelledby="library-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-3">
        <div className="min-w-0">
          <h1 id="library-heading" className="text-2xl font-semibold tracking-tight">
            My library
          </h1>
        </div>
        {online && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Link to="/patterns/deleted" className="text-thread underline underline-offset-4">
              Recently Deleted
            </Link>
            <Link to="/projects?new=1" className="text-thread underline underline-offset-4">
              New project
            </Link>
            <Link
              to="/patterns/new"
              className="inline-flex min-h-10 items-center rounded-control bg-thread px-3 font-semibold text-white"
            >
              Upload
            </Link>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <nav
          aria-label="Library view"
          className="flex shrink-0 gap-1 rounded-lg border border-line bg-white p-0.5"
        >
          <Link
            className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${!clipsView ? "bg-thread text-white" : "text-muted hover:bg-wash"}`}
            aria-current={!clipsView ? "page" : undefined}
            to={`/patterns?${new URLSearchParams(q ? { q } : {}).toString()}`}
          >
            Patterns
          </Link>
          {online && (
            <Link
              className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${clipsView ? "bg-thread text-white" : "text-muted hover:bg-wash"}`}
              aria-current={clipsView ? "page" : undefined}
              to={`/patterns?${new URLSearchParams({ view: "clips", ...(q ? { q } : {}) }).toString()}`}
            >
              All clips
            </Link>
          )}
        </nav>
        <form
          key={`${q}|${tag}|${String(clipsView)}`}
          role="search"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:justify-end"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const next = new URLSearchParams();
            if (clipsView) next.set("view", "clips");
            const search = (form.elements.namedItem("q") as HTMLInputElement).value.trim();
            const filter =
              (form.elements.namedItem("tag") as HTMLInputElement | null)?.value.trim() ?? "";
            if (search) next.set("q", search);
            if (clipsView && filter) next.set("tag", filter);
            setParams(next, { flushSync: true });
          }}
        >
          <div className="min-w-48 flex-1 sm:max-w-sm">
            <label htmlFor="library-search" className="sr-only">
              Search library
            </label>
            <input
              id="library-search"
              name="q"
              defaultValue={q}
              maxLength={200}
              placeholder="Title, designer or tag"
              className="min-h-10 w-full rounded-lg border border-field/70 bg-white px-3 text-sm transition-colors focus:border-thread"
            />
          </div>
          {clipsView && (
            <div className="min-w-40 flex-1 sm:max-w-xs">
              <label htmlFor="clip-tag-filter" className="sr-only">
                Filter by clip tag
              </label>
              <input
                id="clip-tag-filter"
                name="tag"
                defaultValue={tag}
                placeholder="For example, yardage"
                className="min-h-10 w-full rounded-lg border border-field/70 bg-white px-3 text-sm transition-colors focus:border-thread"
              />
            </div>
          )}
          <Button className="!min-h-10 !px-3 text-sm">Search</Button>
          {(q || tag) && (
            <Link
              className="text-thread underline"
              to={clipsView ? "/patterns?view=clips" : "/patterns"}
            >
              Clear search
            </Link>
          )}
        </form>
      </div>

      {added && addedParts.length === 0 && !deletedTitle && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>Added “{added}” to your library
          {filedCount > 0 &&
            ` and filed it under ${String(filedCount)} ${filedCount === 1 ? "project" : "projects"}`}
          .{" "}
          {filedCount > 0 && (
            <Link to="/projects" className="text-thread underline">
              See your projects
            </Link>
          )}
        </p>
      )}
      {addedParts.length > 0 && !deletedTitle && (
        <div role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <p>
            <span aria-hidden="true">✓ </span>
            {addedState?.keptOriginal && added
              ? `Added “${added}” and split it`
              : "Split it"} into {addedParts.length} {addedParts.length === 1 ? "file" : "files"}
            {filedCount > 0 &&
              `, each filed under ${String(filedCount)} ${filedCount === 1 ? "project" : "projects"}`}
            :
          </p>
          <ul className="mt-1 list-disc pl-6">
            {addedParts.map((part) => (
              <li key={part}>{part}</li>
            ))}
          </ul>
        </div>
      )}
      {added && !deletedTitle && notSplit && (
        <p role="alert" className="mt-2 rounded-md border border-danger/40 bg-white p-3">
          <span aria-hidden="true">! </span>It was added whole, without splitting. {notSplit}
        </p>
      )}
      {added && !deletedTitle && notFiled.length > 0 && (
        <p role="alert" className="mt-2 rounded-md border border-danger/40 bg-white p-3">
          <span aria-hidden="true">! </span>It’s in your library, but it wasn’t filed under{" "}
          {notFiled.join(", ")}.
        </p>
      )}

      {assigned && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>
          {assigned}{" "}
          <Link to="/projects" className="text-thread underline">
            See your projects
          </Link>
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

      {!online && (
        <p role="status" className="mt-4 text-sm text-muted">
          Showing only files saved for offline reading on this device. Editing requires a
          connection.
        </p>
      )}
      <div className="mt-3">
        {clipsView && online ? (
          <LibraryClips page={page} q={q} tag={tag} />
        ) : isPending ? (
          <p role="status" className="text-muted">
            Loading your library…
          </p>
        ) : isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load your library. {errorMessage(error)}</p>
            <Button variant="secondary" disabled={isRefetching} onClick={() => void refetch()}>
              {isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="rounded-3xl border border-dashed border-line bg-white p-10 text-center shadow-sm">
            <h2 className="text-lg font-semibold">
              {q ? "No matching files" : "Your library is empty"}
            </h2>
            <p className="mt-2 text-muted">
              {q
                ? "Try another title, designer or tag, or clear your search."
                : online
                  ? "Add a pattern, its instructions or any other file and it will appear here."
                  : "Open a file while online to save a copy for offline reading."}
            </p>
            {online && (
              <Link to="/patterns/new" className="mt-4 inline-block text-thread underline">
                Upload your first file
              </Link>
            )}
          </div>
        ) : data.items.length === 0 ? (
          <p>
            There are no files on page {page}.{" "}
            <Link to="/patterns" className="text-thread underline">
              Go to the first page
            </Link>
          </p>
        ) : (
          <>
            <p className="text-sm font-semibold text-muted">
              {data.total} {data.total === 1 ? "file" : "files"} in your collection
            </p>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-2">
              {data.items.map((pattern) => (
                <PatternRow
                  key={pattern.id}
                  pattern={pattern}
                  onDeleted={setDeletedTitle}
                  onAssigned={setAssigned}
                  readOnly={!online}
                />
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
  onAssigned,
  readOnly = false,
}: {
  pattern: Pattern;
  onDeleted: (title: string) => void;
  onAssigned: (message: string) => void;
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const menu = useActionMenu();
  const [assigning, setAssigning] = useState(false);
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
    <li
      className="group min-w-0 rounded-2xl border border-line bg-white p-4 shadow-[0_3px_15px_rgb(7_70_106/0.05)] transition-all hover:-translate-y-0.5 hover:border-sky/60 hover:shadow-[0_8px_24px_rgb(7_70_106/0.10)] focus-within:border-thread 2xl:rounded-card"
      onContextMenu={(event) => {
        if (readOnly) return;
        // Right-click opens the same menu as the ⋯ button.
        event.preventDefault();
        menu.openAt(event.clientX, event.clientY);
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Link to={`/patterns/${String(pattern.id)}`} tabIndex={-1} aria-hidden="true">
            <PatternPreview patternId={pattern.id} />
          </Link>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">
              <Link
                to={`/patterns/${String(pattern.id)}`}
                className="text-ink underline decoration-transparent underline-offset-4 transition-colors hover:text-thread hover:decoration-thread focus-visible:decoration-thread"
              >
                {pattern.title}
              </Link>
            </h2>
            <p className="flex flex-wrap items-center gap-x-2 text-muted">
              <KindBadge kind={pattern.kind} kindName={pattern.kind_name} />
              {pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
            </p>
            {pattern.designer_tags.length > 0 && (
              <ul aria-label="Designer Tags" className="mt-2 flex flex-wrap gap-2">
                {pattern.designer_tags.map((tag) => (
                  <li
                    key={tag}
                    className="rounded-full border border-sky/35 bg-wash px-2 py-1 text-xs font-semibold text-navy"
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
        </div>
        {!confirming && !readOnly && (
          <div className="flex items-center gap-1">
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
            <MenuButton menu={menu} label={`More for ${pattern.title}`} />
          </div>
        )}
        {menu.open && (
          <ActionMenu
            menu={menu}
            label={pattern.title}
            items={[
              { label: "Open", onSelect: () => void navigate(`/patterns/${String(pattern.id)}`) },
              {
                label: "Print",
                onSelect: () => {
                  printFile(pattern.id);
                },
              },
              {
                label: "Add to projects…",
                onSelect: () => {
                  setAssigning(true);
                },
              },
            ]}
          />
        )}
      </div>
      {assigning && (
        <AssignProjectsDialog
          patternId={pattern.id}
          title={pattern.title}
          onClose={() => {
            setAssigning(false);
          }}
          onSaved={(message) => {
            setAssigning(false);
            onAssigned(message);
          }}
        />
      )}
      {confirming && !readOnly && (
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
