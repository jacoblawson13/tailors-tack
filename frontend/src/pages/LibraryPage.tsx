import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { errorMessage, type Pattern } from "../api/client";
import { usePatternFolder, usePatternFolders, useRemoveFromFolder } from "../api/patternFolders";
import { useDeletePattern, usePatterns, type PatternFilter } from "../api/queries";
import { useOfflineDownloads } from "../api/useOfflineDownloads";
import { ActionMenu, MenuButton, useActionMenu } from "../components/ActionMenu";
import { AssignProjectsDialog } from "../components/AssignProjectsDialog";
import { BulkProjectsDialog, type ChosenFile } from "../components/BulkProjectsDialog";
import { Button } from "../components/Button";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { Pagination, readPage } from "../components/Pagination";
import { KindBadge } from "../components/KindBadge";
import { OfflineBadge } from "../components/OfflineBadge";
import {
  filesCount,
  GroupIntoFolderDialog,
  PatternFolderCard,
  useFolderActions,
} from "../components/PatternFolderCard";
import { PatternPreview } from "../components/PatternPreview";
import { PrintDialog } from "../components/PrintDialog";
import { LibraryClips } from "../components/LibraryClips";
import { PatternScanner } from "../components/scanner/PatternScanner";
import { formatDate, formatFileSize } from "../lib/format";
import { useOnlineStatus } from "../lib/useOnlineStatus";

export interface AddedState {
  added?: string;
  /** The pattern folder the new file went into. */
  folder?: string;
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
  const folderParam = Number(params.get("folder"));
  // Inside one pattern folder ("Fall Dress"), only its files show.
  const folderId = Number.isInteger(folderParam) && folderParam >= 1 ? folderParam : null;
  const location = useLocation();
  const addedState = location.state as AddedState | null;
  const added = addedState?.added;
  const filedCount = addedState?.filedUnder?.length ?? 0;
  const notFiled = addedState?.notFiled ?? [];
  const addedParts = addedState?.addedParts ?? [];
  const notSplit = addedState?.notSplit;
  // Online, the library shows pattern folders, then the files on their own. Offline,
  // every file saved on this device shows, as before folders.
  const only: PatternFilter = !online ? {} : folderId ? { folderId } : { inFolder: false };
  const showFolders = online && !clipsView && folderId === null;
  const folders = usePatternFolders(q);
  const hasFolders = showFolders && (folders.data?.total ?? 0) > 0;
  const { data, isPending, isError, error, refetch, isRefetching } = usePatterns(page, q, only);
  const [notice, setNotice] = useState("");
  const [deletedTitle, setDeletedTitle] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const deletedRef = useRef<HTMLParagraphElement>(null);
  const [assigned, setAssigned] = useState("");
  // Files ticked for a bulk action. They stay ticked across pages and searches.
  const [selected, setSelected] = useState<ChosenFile[]>([]);
  const [deletedCount, setDeletedCount] = useState(0);
  const toggleSelected = (file: ChosenFile, on: boolean) => {
    setSelected((all) => (on ? [...all, file] : all.filter((f) => f.id !== file.id)));
  };

  // The deleted pattern's row is gone, so focus moves to the message about it.
  useEffect(() => {
    if (deletedTitle) deletedRef.current?.focus();
  }, [deletedTitle]);

  return (
    <section aria-labelledby="library-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-3">
        <div className="min-w-0">
          <h1 id="library-heading" className="text-2xl font-semibold tracking-tight">
            Pattern Library
          </h1>
        </div>
        {online && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Link to="/patterns/deleted" className="text-thread underline underline-offset-4">
              Recently Deleted
            </Link>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setScannerOpen(true);
              }}
            >
              Scan Document
            </Button>
            <Link
              to="/patterns/new"
              className="inline-flex min-h-10 items-center rounded-control bg-thread px-3 font-semibold text-white"
            >
              Upload
            </Link>
          </div>
        )}
      </div>

      {scannerOpen && (
        <PatternScanner
          onClose={() => {
            setScannerOpen(false);
          }}
        />
      )}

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
            Files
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

      {notice && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>
          {notice}
        </p>
      )}

      {online && !clipsView && folderId !== null && (
        <FolderHeader folderId={folderId} onDone={setNotice} />
      )}

      {added && addedParts.length === 0 && !deletedTitle && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>Added “{added}” to{" "}
          {addedState.folder ? `the “${addedState.folder}” pattern folder` : "your library"}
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

      {deletedCount > 0 && !deletedTitle && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>Moved {deletedCount}{" "}
          {deletedCount === 1 ? "file" : "files"} to{" "}
          <Link to="/patterns/deleted" className="text-thread underline">
            Recently Deleted
          </Link>
          . You can restore them for 30 days.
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
      {showFolders && (
        <FoldersSection
          q={q}
          folders={folders}
          onDone={(message) => {
            setNotice(message);
          }}
        />
      )}
      <div className="mt-3">
        {showFolders && hasFolders && (data?.total ?? 0) > 0 && (
          <h2 className="mb-2 mt-6 text-lg font-semibold">Files on their own</h2>
        )}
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
        ) : data.total === 0 &&
          (hasFolders || folders.isPending) &&
          showFolders ? null : data.total === 0 && folderId !== null && online ? (
          <p className="text-muted">There are no files in this pattern folder.</p>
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
                  : "While online, choose Make available offline from a file’s or project’s ⋯ menu to read it here without a connection."}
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
              {folderId !== null && online
                ? `${filesCount(data.total)} in this pattern folder`
                : hasFolders
                  ? `${filesCount(data.total)} not in a pattern folder`
                  : `${filesCount(data.total)} in your collection`}
            </p>
            {online && (
              <SelectionBar
                selected={selected}
                pageFiles={data.items.map((p) => ({ id: p.id, title: p.title }))}
                onChange={setSelected}
                onAssigned={(message) => {
                  setSelected([]);
                  setAssigned(message);
                }}
                onGrouped={(message) => {
                  setSelected([]);
                  setAssigned("");
                  setNotice(message);
                }}
                onDeleted={(count) => {
                  setSelected([]);
                  setDeletedTitle(null);
                  setAssigned("");
                  setDeletedCount(count);
                }}
              />
            )}
            <ul className="mt-3 grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {data.items.map((pattern) => (
                <PatternRow
                  key={pattern.id}
                  pattern={pattern}
                  selected={selected.some((f) => f.id === pattern.id)}
                  onSelect={(on) => {
                    toggleSelected({ id: pattern.id, title: pattern.title }, on);
                  }}
                  onDeleted={(title) => {
                    setDeletedCount(0);
                    setSelected((all) => all.filter((f) => f.id !== pattern.id));
                    setDeletedTitle(title);
                  }}
                  onAssigned={setAssigned}
                  onFoldered={(message) => {
                    setSelected((all) => all.filter((f) => f.id !== pattern.id));
                    setNotice(message);
                  }}
                  folderId={online ? folderId : null}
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
  selected,
  onSelect,
  onDeleted,
  onAssigned,
  onFoldered,
  folderId,
  readOnly = false,
}: {
  pattern: Pattern;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onDeleted: (title: string) => void;
  onAssigned: (message: string) => void;
  /** Called with a sentence after it moves into or out of a pattern folder. */
  onFoldered: (message: string) => void;
  /** The pattern folder being shown, if any: its menu can take the file out. */
  folderId: number | null;
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const menu = useActionMenu();
  const [assigning, setAssigning] = useState(false);
  const [moving, setMoving] = useState(false);
  const takeOut = useRemoveFromFolder();
  const [printing, setPrinting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useDeletePattern();
  const returnFocus = useRef(false);
  const downloads = useOfflineDownloads();
  const offlineItem = downloads.menuItem("file", pattern.id);

  // After Cancel, focus goes back to the ⋯ button whose menu asked the question.
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      document.getElementById(menu.buttonId)?.focus();
    }
  }, [confirming, menu.buttonId]);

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
              <OfflineBadge
                status={downloads.fileStatus(pattern.id)}
                className="ml-1.5 align-middle"
              />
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
        {!readOnly && (
          <div className="flex items-center gap-1">
            {/* A roomy box around the checkbox keeps it an easy tap target. */}
            <label className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control hover:bg-wash">
              <input
                type="checkbox"
                className="size-5 accent-thread"
                aria-label={`Select ${pattern.title}`}
                checked={selected}
                onChange={(event) => {
                  onSelect(event.target.checked);
                }}
              />
            </label>
            {!confirming && <MenuButton menu={menu} label={`More for ${pattern.title}`} />}
          </div>
        )}
        {menu.open && !readOnly && (
          <ActionMenu
            menu={menu}
            label={pattern.title}
            items={[
              { label: "Open", onSelect: () => void navigate(`/patterns/${String(pattern.id)}`) },
              {
                label: "Print",
                onSelect: () => {
                  setPrinting(true);
                },
              },
              ...(offlineItem ? [offlineItem] : []),
              {
                label: "Add to projects…",
                onSelect: () => {
                  setAssigning(true);
                },
              },
              {
                label: "Move to pattern folder…",
                onSelect: () => {
                  setMoving(true);
                },
              },
              ...(folderId !== null && pattern.group_id === folderId
                ? [
                    {
                      label: "Remove from this folder",
                      onSelect: () => {
                        // Awaited, not a mutate callback: the row leaves the list as
                        // soon as the folder refreshes, and the message must still show.
                        void takeOut.mutateAsync({ folderId, patternId: pattern.id }).then(
                          () => {
                            onFoldered(
                              `Took “${pattern.title}” out of the pattern folder. It’s still in your library.`,
                            );
                          },
                          (failure: unknown) => {
                            onFoldered(`“${pattern.title}” wasn’t moved. ${errorMessage(failure)}`);
                          },
                        );
                      },
                    },
                  ]
                : []),
              {
                label: "Delete…",
                onSelect: () => {
                  setConfirming(true);
                },
              },
            ]}
          />
        )}
      </div>
      {printing && (
        <PrintDialog
          patternId={pattern.id}
          title={pattern.title}
          onClose={() => {
            setPrinting(false);
          }}
        />
      )}
      {moving && (
        <GroupIntoFolderDialog
          files={[{ id: pattern.id, title: pattern.title }]}
          onClose={() => {
            setMoving(false);
          }}
          onSaved={(message) => {
            setMoving(false);
            onFoldered(message);
          }}
        />
      )}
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
          confirmLabel="Delete file"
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

/**
 * Tick files, then act on all of them at once: add them to projects, start a
 * project with them, or move them to Recently Deleted.
 */
function SelectionBar({
  selected,
  pageFiles,
  onChange,
  onAssigned,
  onGrouped,
  onDeleted,
}: {
  selected: readonly ChosenFile[];
  pageFiles: readonly ChosenFile[];
  onChange: (files: ChosenFile[]) => void;
  onAssigned: (message: string) => void;
  onGrouped: (message: string) => void;
  onDeleted: (count: number) => void;
}) {
  const [dialog, setDialog] = useState<"add" | "new" | "group" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const remove = useDeletePattern();
  const count = selected.length;
  const allOnPage = pageFiles.every((f) => selected.some((s) => s.id === f.id));
  const files = `${String(count)} ${count === 1 ? "file" : "files"}`;

  async function deleteAll() {
    setDeleting(true);
    setDeleteError(undefined);
    const failed: { file: ChosenFile; reason: string }[] = [];
    let done = 0;
    for (const file of selected) {
      try {
        await remove.mutateAsync(file.id);
        done++;
      } catch (error) {
        failed.push({ file, reason: errorMessage(error) });
      }
    }
    setDeleting(false);
    if (failed.length) {
      const list = failed.map(({ file, reason }) => `“${file.title}” (${reason})`).join(", ");
      setDeleteError(`Some files weren’t deleted: ${list}.`);
      // Only the ones that are still here stay ticked.
      onChange(failed.map(({ file }) => file));
      return;
    }
    setConfirming(false);
    onDeleted(done);
  }

  return (
    <div
      role="region"
      aria-label="Selected files"
      className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-2"
    >
      <label className="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold">
        <input
          type="checkbox"
          className="size-5 accent-thread"
          checked={pageFiles.length > 0 && allOnPage}
          onChange={(event) => {
            const others = selected.filter((s) => !pageFiles.some((f) => f.id === s.id));
            onChange(event.target.checked ? [...others, ...pageFiles] : others);
          }}
        />
        Select All
      </label>
      {count > 0 && (
        <>
          <span className="px-2 text-sm font-semibold" aria-live="polite">
            {files} selected
          </span>
          <Button
            variant="secondary"
            className="!min-h-10 text-sm"
            onClick={() => {
              setDialog("add");
            }}
          >
            Add to project
          </Button>
          <Button
            variant="secondary"
            className="!min-h-10 text-sm"
            onClick={() => {
              setDialog("new");
            }}
          >
            New project
          </Button>
          <Button
            variant="secondary"
            className="!min-h-10 text-sm"
            onClick={() => {
              setDialog("group");
            }}
          >
            Group into pattern folder
          </Button>
          <Button
            variant="secondary"
            className="!min-h-10 text-sm"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete
          </Button>
          <Button
            variant="secondary"
            className="!min-h-10 text-sm"
            onClick={() => {
              onChange([]);
              setConfirming(false);
            }}
          >
            Clear
          </Button>
        </>
      )}
      {confirming && count > 0 && (
        <div className="w-full">
          <ConfirmPanel
            message={`Move ${files} to Recently Deleted? Their clips go with them. You can restore them for 30 days.`}
            confirmLabel={`Delete ${files}`}
            pendingLabel="Deleting…"
            isPending={deleting}
            error={deleteError}
            onConfirm={() => void deleteAll()}
            onCancel={() => {
              setConfirming(false);
              setDeleteError(undefined);
            }}
          />
        </div>
      )}
      {dialog === "group" && (
        <GroupIntoFolderDialog
          files={selected}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(message) => {
            setDialog(null);
            onGrouped(message);
          }}
        />
      )}
      {(dialog === "add" || dialog === "new") && (
        <BulkProjectsDialog
          files={selected}
          startNew={dialog === "new"}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(message) => {
            setDialog(null);
            onAssigned(message);
          }}
        />
      )}
    </div>
  );
}

/** The pattern folders, above the files on their own. */
function FoldersSection({
  q,
  folders,
  onDone,
}: {
  q: string;
  folders: ReturnType<typeof usePatternFolders>;
  onDone: (message: string) => void;
}) {
  // The files below say they are loading; one message is enough.
  if (folders.isPending) return null;
  if (folders.isError) {
    return (
      <div role="alert" className="mt-3 space-y-3">
        <p>We couldn’t load your pattern folders. {errorMessage(folders.error)}</p>
        <Button
          variant="secondary"
          disabled={folders.isRefetching}
          onClick={() => void folders.refetch()}
        >
          {folders.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }
  const { items, total } = folders.data;
  if (total === 0) return null;
  return (
    <section aria-labelledby="folders-heading" className="mt-4">
      <h2 id="folders-heading" className="text-lg font-semibold">
        Pattern folders
      </h2>
      <ul className="mt-2 grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {items.map((folder) => (
          <PatternFolderCard key={folder.id} folder={folder} onDone={onDone} />
        ))}
      </ul>
      {total > items.length && (
        <p className="mt-2 text-sm text-muted">
          Showing {items.length} of {total} pattern folders.{" "}
          {q ? "Narrow your search to find others." : "Search to find others."}
        </p>
      )}
    </section>
  );
}

/** Inside one pattern folder: its name, Upload to this folder, and its ⋯ menu. */
function FolderHeader({
  folderId,
  onDone,
}: {
  folderId: number;
  onDone: (message: string) => void;
}) {
  const folder = usePatternFolder(folderId);
  if (folder.isPending) {
    return (
      <p role="status" className="mt-4 text-muted">
        Loading this pattern folder…
      </p>
    );
  }
  if (folder.isError) {
    return (
      <div role="alert" className="mt-4 space-y-3">
        <p>We couldn’t open this pattern folder. {errorMessage(folder.error)}</p>
        <Link to="/patterns" className="text-thread underline">
          Back to Pattern Library
        </Link>
      </div>
    );
  }
  return <FolderHeaderLoaded folder={folder.data} onDone={onDone} />;
}

function FolderHeaderLoaded({
  folder,
  onDone,
}: {
  folder: NonNullable<ReturnType<typeof usePatternFolder>["data"]>;
  onDone: (message: string) => void;
}) {
  const navigate = useNavigate();
  const menu = useActionMenu();
  const actions = useFolderActions(folder, onDone, {
    afterRemoved: () => void navigate("/patterns"),
  });
  return (
    <div className="mt-4">
      <Link to="/patterns" className="text-sm text-thread underline underline-offset-4">
        ← Pattern Library
      </Link>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold break-words">{folder.name}</h2>
        <div className="flex items-center gap-2">
          <Link
            to={`/patterns/new?folder=${String(folder.id)}`}
            className="inline-flex min-h-10 items-center rounded-control bg-thread px-3 text-sm font-semibold text-white"
          >
            Upload to this folder
          </Link>
          {!actions.confirming && <MenuButton menu={menu} label={`More for ${folder.name}`} />}
          {menu.open && (
            <ActionMenu
              menu={menu}
              label={folder.name}
              items={actions.items.filter((item) => item.label !== "Open")}
            />
          )}
        </div>
      </div>
      {actions.panel}
    </div>
  );
}
