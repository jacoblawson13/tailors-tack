import { useEffect, useRef, useState } from "react";

import { errorMessage, type Clip } from "../api/client";
import {
  useAssignClipProject,
  useClips,
  useDeleteClip,
  useProjects,
  useRenameClip,
} from "../api/queries";
import { clipSize, resizeTo } from "../lib/boardLayout";
import type { PdfDocument, PdfPage } from "../lib/pdf";
import { validateClipTitle } from "../lib/validation";
import { Button } from "./Button";
import { ClipDescriptionEditor } from "./ClipDescriptionEditor";
import { ClipPicture } from "./ClipPicture";
import { ClipTagsEditor } from "./ClipTagsEditor";
import { ConfirmPanel } from "./ConfirmPanel";

const LETTER = { width: 612, height: 792 };

/** A PDF's clips, with optional project filing. The removed Whiteboard is not loaded. */
export function ClipsList({
  doc,
  patternId,
  restoreClipId = null,
  onShowInPdf,
}: {
  doc: PdfDocument;
  patternId: number;
  restoreClipId?: number | null;
  onShowInPdf: (clip: Clip) => void;
}) {
  const clips = useClips(patternId);
  const projects = useProjects(patternId);
  const [projectFilter, setProjectFilter] = useState<string>("all");
  if (clips.isPending)
    return (
      <p role="status" className="text-muted">
        Loading clips…
      </p>
    );
  if (clips.isError) {
    return (
      <div role="alert" className="space-y-3">
        <p>We couldn’t load the clips. {errorMessage(clips.error)}</p>
        <Button
          variant="secondary"
          disabled={clips.isRefetching}
          onClick={() => void clips.refetch()}
        >
          {clips.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }
  if (clips.data.items.length === 0) {
    return (
      <section aria-labelledby="no-clips-heading" className="rounded-md bg-white p-6 shadow-sm">
        <h2 id="no-clips-heading" className="text-lg font-semibold">
          No clips yet
        </h2>
        <p className="mt-2">
          Switch to the file, press “Clip an area”, and drag over the part of a page you want to
          keep.
        </p>
      </section>
    );
  }
  const filings = projects.data?.items ?? [];
  const visibleClips = clips.data.items.filter((clip) =>
    projectFilter === "all"
      ? true
      : projectFilter === "unassigned"
        ? clip.project_id === null
        : clip.project_id === Number(projectFilter),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-line bg-white px-4 py-4 shadow-sm sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-semibold">Saved clips</h2>
          <p className="mt-1 text-sm text-muted">
            {String(clips.data.items.length)} total. Choose a clip to view details, edit its
            project, or return to its PDF page.
          </p>
        </div>
        <label className="block w-full text-sm font-semibold sm:w-64">
          Filter clips by project
          <select
            className="mt-1 min-h-11 w-full rounded-control border border-field/70 bg-white px-3 py-2 text-base font-normal"
            value={projectFilter}
            onChange={(event) => {
              setProjectFilter(event.target.value);
            }}
          >
            <option value="all">All clips</option>
            <option value="unassigned">Unassigned clips</option>
            {filings.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {visibleClips.length > 0 ? (
        <PatternClipList
          doc={doc}
          patternId={patternId}
          clips={visibleClips}
          projects={filings}
          restoreClipId={restoreClipId}
          onShowInPdf={onShowInPdf}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-8 text-center">
          <p className="font-semibold">No clips in the selected project.</p>
          <p className="mt-1 text-sm text-muted">
            Clips assigned to other projects are still saved. Change the filter to see them.
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setProjectFilter("all");
            }}
          >
            Show all clips
          </Button>
        </div>
      )}
    </div>
  );
}

function PatternClipList({
  doc,
  patternId,
  clips,
  projects,
  restoreClipId,
  onShowInPdf,
}: {
  doc: PdfDocument;
  patternId: number;
  clips: Clip[];
  projects: { id: number; name: string }[];
  restoreClipId: number | null;
  onShowInPdf: (clip: Clip) => void;
}) {
  const { pages, failed } = usePages(
    doc,
    clips.map((clip) => clip.page_number),
  );
  const [selected, setSelected] = useState<number | null>(restoreClipId);
  const assignProject = useAssignClipProject(patternId);
  const renameClip = useRenameClip(patternId);
  const deleteClip = useDeleteClip(patternId);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [editingTags, setEditingTags] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [titleError, setTitleError] = useState<string | undefined>();
  const selectedButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (restoreClipId === null) return;
    selectedButton.current?.scrollIntoView({ block: "nearest" });
    selectedButton.current?.focus({ preventScroll: true });
  }, [restoreClipId]);
  return (
    <section aria-label="Pattern clip list" className="space-y-3">
      <p className="text-sm text-muted">
        Showing {String(clips.length)} {clips.length === 1 ? "clip" : "clips"}.
      </p>
      <ul aria-label="Pattern clips" className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {clips.map((clip) => {
          const name = clip.title ?? "Untitled clip";
          const page = pages.get(clip.page_number) ?? null;
          const printed = clipSize(clip, page ?? LETTER);
          const width = Math.min(printed.width, 180);
          const size = resizeTo(printed, width);
          const open = selected === clip.id;
          return (
            <li
              key={clip.id}
              className={`min-w-0 rounded-2xl border bg-white p-4 shadow-sm transition-colors focus-within:border-thread hover:border-sky ${open ? "border-thread/60" : "border-line"}`}
            >
              <button
                ref={clip.id === restoreClipId ? selectedButton : undefined}
                type="button"
                aria-label={`${name}, page ${String(clip.page_number)}`}
                aria-expanded={open}
                aria-controls={`clip-details-${String(clip.id)}`}
                className="flex min-h-32 w-full items-center gap-4 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-thread"
                onClick={() => {
                  setSelected(open ? null : clip.id);
                }}
              >
                <span className="max-w-[43%] shrink-0 overflow-hidden rounded-lg border border-line bg-paper">
                  <ClipPicture
                    clip={clip}
                    page={page}
                    pageFailed={failed.has(clip.page_number)}
                    size={size}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold break-words">{name}</span>
                  <span className="mt-0.5 block text-sm text-muted">
                    Page {String(clip.page_number)}
                  </span>
                  <span className="mt-2 inline-flex max-w-full rounded-full border border-sky/40 bg-wash px-2.5 py-1 text-xs font-semibold text-navy break-words">
                    Project:{" "}
                    {clip.project_id === null
                      ? "Unassigned"
                      : (projects.find((project) => project.id === clip.project_id)?.name ??
                        "Project not currently available")}
                  </span>
                  <span className="mt-2 block text-xs text-muted break-words">
                    {clip.tags.length ? `Tags: ${clip.tags.join(", ")}` : "No tags"}
                  </span>
                  <span className="mt-2 block text-xs font-semibold text-thread">
                    {open ? "Hide details ↑" : "View details →"}
                  </span>
                </span>
              </button>
              {open && (
                <div
                  id={`clip-details-${String(clip.id)}`}
                  role="group"
                  aria-label={`Details for ${name}`}
                  className="mt-3 border-t border-line pt-3"
                >
                  <p className="text-sm">
                    Source: page {String(clip.page_number)} of this pattern.
                  </p>
                  <label className="mt-2 block text-sm" htmlFor={`clip-project-${String(clip.id)}`}>
                    Project
                  </label>
                  <select
                    id={`clip-project-${String(clip.id)}`}
                    className="mt-1 min-h-11 w-full rounded border border-line bg-white p-2"
                    value={clip.project_id ?? ""}
                    disabled={assignProject.isPending}
                    onChange={(event) => {
                      assignProject.mutate({
                        clipId: clip.id,
                        projectId: event.target.value ? Number(event.target.value) : null,
                      });
                    }}
                  >
                    <option value="">Unassigned</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                  {assignProject.isError && (
                    <p role="alert">
                      Couldn’t update the clip’s project. {errorMessage(assignProject.error)}
                    </p>
                  )}
                  <ClipDescriptionEditor key={clip.id} clip={clip} patternId={patternId} />
                  {editingTags === clip.id && (
                    <ClipTagsEditor
                      clip={clip}
                      onDone={() => {
                        setEditingTags(null);
                      }}
                    />
                  )}
                  {renaming === clip.id && (
                    <form
                      className="mt-3 space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const problem = validateClipTitle(titleDraft);
                        setTitleError(problem);
                        if (problem) return;
                        renameClip.mutate(
                          { clipId: clip.id, title: titleDraft.trim() },
                          {
                            onSuccess: () => {
                              setRenaming(null);
                            },
                          },
                        );
                      }}
                    >
                      <label className="block text-sm" htmlFor={`rename-clip-${String(clip.id)}`}>
                        Clip title
                      </label>
                      <input
                        id={`rename-clip-${String(clip.id)}`}
                        className="min-h-11 w-full rounded border border-line bg-white p-2"
                        aria-invalid={Boolean(titleError)}
                        value={titleDraft}
                        onChange={(event) => {
                          setTitleDraft(event.target.value);
                          setTitleError(undefined);
                        }}
                      />
                      {titleError && <p role="alert">{titleError}</p>}
                      {renameClip.isError && (
                        <p role="alert">
                          The clip wasn’t renamed. {errorMessage(renameClip.error)}
                        </p>
                      )}
                      <div className="flex gap-2">
                        <Button disabled={renameClip.isPending}>Save clip title</Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setRenaming(null);
                          }}
                        >
                          Cancel rename
                        </Button>
                      </div>
                    </form>
                  )}
                  {deleting === clip.id && (
                    <ConfirmPanel
                      message={`Delete ${name}? This removes the clip, not its original PDF.`}
                      confirmLabel="Delete clip"
                      pendingLabel="Deleting…"
                      isPending={deleteClip.isPending}
                      error={deleteClip.isError ? errorMessage(deleteClip.error) : undefined}
                      onConfirm={() => {
                        deleteClip.mutate(clip.id, {
                          onSuccess: () => {
                            setDeleting(null);
                            setSelected(null);
                          },
                        });
                      }}
                      onCancel={() => {
                        setDeleting(null);
                      }}
                    />
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setTitleDraft(clip.title ?? "");
                        setTitleError(undefined);
                        renameClip.reset();
                        setRenaming(clip.id);
                      }}
                    >
                      Rename
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingTags(clip.id);
                      }}
                    >
                      Edit tags
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        deleteClip.reset();
                        setDeleting(clip.id);
                      }}
                    >
                      Delete
                    </Button>
                    <Button
                      onClick={() => {
                        onShowInPdf(clip);
                      }}
                    >
                      Show in file
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelected(null);
                      }}
                    >
                      Close details
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The pages the clips come from, keyed by page number, as each one loads. */
function usePages(doc: PdfDocument, pageNumbers: readonly number[]) {
  const [pages, setPages] = useState<ReadonlyMap<number, PdfPage>>(new Map());
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
  const wanted = [...new Set(pageNumbers)].sort((a, b) => a - b).join(",");

  useEffect(() => {
    let cancelled = false;
    for (const pageNumber of wanted.split(",").map(Number)) {
      doc.getPage(pageNumber).then(
        (page) => {
          if (!cancelled) setPages((loaded) => new Map(loaded).set(pageNumber, page));
        },
        () => {
          if (!cancelled) setFailed((broken) => new Set(broken).add(pageNumber));
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [doc, wanted]);

  return { pages, failed };
}
