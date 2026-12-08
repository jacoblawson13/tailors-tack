import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import { errorMessage } from "../api/client";
import { useProjectList, type ProjectStatus } from "../api/queries";
import { Button } from "../components/Button";
import { FolderTile } from "../components/FolderTile";
import { NewProjectForm } from "../components/NewProjectForm";
import { OutcomeLine } from "../components/Outcome";
import { OfflineBadge } from "../components/OfflineBadge";
import { ProjectsShell, useItemMenus } from "../components/ProjectsShell";
import { OfflineProjectsList } from "./OfflineProjects";
import { byName } from "../lib/projectOrder";
import { useFolderDrop, type Outcome } from "../lib/useFolderDrop";
import { useOnlineStatus } from "../lib/useOnlineStatus";

/**
 * Her Projects, alphabetically (SCRUM-26). Projects do not nest: folders were
 * removed in Sprint 4 (item 4). Drag a file out of one project onto another to
 * move it there, or use its ⋯ menu.
 */
export function ProjectsPage() {
  const online = useOnlineStatus();
  if (!online) {
    return (
      <section aria-labelledby="projects-heading">
        <h1 id="projects-heading" className="text-3xl font-semibold tracking-tight">
          Projects
        </h1>
        <OfflineProjectsList />
      </section>
    );
  }
  return <OnlineProjects />;
}

function OnlineProjects() {
  const online = useOnlineStatus();
  const [params, setParams] = useSearchParams();
  const status = statusFrom(params.get("status"));
  const [search, setSearch] = useState(params.get("q") ?? "");
  const q = useDebounced(search.trim(), 250);
  const projects = useProjectList(q, status);
  const arrived = (useLocation().state as { outcome?: Outcome } | null)?.outcome ?? null;
  const folders = useFolderDrop(arrived);
  const menus = useItemMenus(folders);
  const [adding, setAdding] = useState(params.get("new") === "1");
  const newButton = useRef<HTMLButtonElement>(null);
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<"new" | "outcome" | null>(null);

  // The form that had focus is gone: move focus to its button or to the message.
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    (target === "new" ? newButton : outcomeRef).current?.focus();
  });

  const closeForm = () => {
    setAdding(false);
    // A reload should not reopen a form she has finished with.
    if (params.has("new")) {
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
  };

  // Search and filter live in the address, so Back from a project keeps them.
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if (q !== (params.get("q") ?? "")) setParam("q", q || null);
    // Only a settled search should rewrite the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const narrowed = q !== "" || status !== null;

  return (
    <ProjectsShell folders={folders}>
      <section aria-labelledby="projects-heading">
        <div className="relative overflow-hidden rounded-[26px] border border-line/80 bg-[linear-gradient(120deg,#fff_0%,#eaf8fe_100%)] p-5 shadow-[0_8px_32px_rgb(7_70_106/0.05)] sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 size-60 rounded-full border-[36px] border-white/50"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-navy/70">
                Your workspace
              </p>
              <h1
                id="projects-heading"
                className="text-3xl font-semibold tracking-tight sm:text-4xl"
              >
                Projects
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
                Keep each make organized as its own project, with patterns and notes together.
              </p>
            </div>
            {online && (
              <div className="flex flex-wrap gap-2">
                {!adding && (
                  <Button
                    ref={newButton}
                    onClick={() => {
                      folders.setOutcome(null);
                      setAdding(true);
                    }}
                  >
                    New project
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {online && adding && (
          <div className="mt-5">
            <NewProjectForm
              onSaved={(project) => {
                closeForm();
                folders.setOutcome({ ok: true, text: `Project “${project.name}” saved.` });
                focusNext.current = "outcome";
              }}
              onCancel={() => {
                closeForm();
                focusNext.current = "new";
              }}
            />
          </div>
        )}

        <OutcomeLine ref={outcomeRef} outcome={folders.outcome} />

        <ProjectFilters
          search={search}
          onSearch={setSearch}
          status={status}
          onStatus={(next) => {
            setParam("status", next);
          }}
        />

        {online && (
          <div className="mt-4">
            {projects.isPending ? (
              <p role="status" className="text-muted">
                Loading your projects…
              </p>
            ) : projects.isError ? (
              <div role="alert" className="space-y-3">
                <p>We couldn’t load your projects. {errorMessage(projects.error)}</p>
                <Button
                  variant="secondary"
                  disabled={projects.isRefetching}
                  onClick={() => void projects.refetch()}
                >
                  {projects.isRefetching ? "Trying again…" : "Try again"}
                </Button>
              </div>
            ) : projects.data.items.length === 0 && narrowed ? (
              <div className="rounded-3xl border border-dashed border-line bg-white p-10 text-center shadow-sm">
                <h2 className="text-lg font-semibold">No projects match</h2>
                <p className="mt-2 text-muted">{noMatch(q, status)}</p>
              </div>
            ) : projects.data.items.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-line bg-white p-10 text-center shadow-sm">
                <h2 className="text-lg font-semibold">No projects yet</h2>
                <p className="mt-2 text-muted">
                  Press New project to start one, then add patterns to it.
                </p>
              </div>
            ) : (
              <>
                <h2 className="sr-only">Your projects</h2>
                <p role="status" className="sr-only">
                  {narrowed ? countLabel(projects.data.total) : ""}
                </p>
                <ul
                  aria-label="Your projects"
                  className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4"
                >
                  {byName(projects.data.items).map((project) => (
                    <FolderTile
                      key={project.id}
                      project={project}
                      onDrop={(item) => void folders.drop(item, project)}
                      menuItems={menus.folderMenu(project)}
                      badge={<OfflineBadge status={menus.downloads.projectStatus(project.id)} />}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {menus.dialog}
      </section>
    </ProjectsShell>
  );
}

const STATUS_OPTIONS: { value: ProjectStatus | null; label: string }[] = [
  { value: null, label: "All" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
];

function statusFrom(value: string | null): ProjectStatus | null {
  return value === "completed" || value === "in_progress" ? value : null;
}

function countLabel(total: number): string {
  return `${String(total)} ${total === 1 ? "project" : "projects"} found.`;
}

function noMatch(q: string, status: ProjectStatus | null): string {
  const which =
    status === "completed"
      ? "completed projects"
      : status === "in_progress"
        ? "projects in progress"
        : "projects";
  return q ? `None of your ${which} have “${q}” in the name.` : `You have no ${which}.`;
}

/** Waits until `value` has stopped changing for `ms`, so typing does not search on every key. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(value);
    }, ms);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, ms]);
  return settled;
}

/**
 * Search box and the All / In progress / Completed switch (Sprint 5 feature 2). The
 * switch is a row of toggle buttons; the pressed one is filled, and says so to a
 * screen reader with aria-pressed.
 */
function ProjectFilters({
  search,
  onSearch,
  status,
  onStatus,
}: {
  search: string;
  onSearch: (value: string) => void;
  status: ProjectStatus | null;
  onStatus: (value: ProjectStatus | null) => void;
}) {
  const searchId = useId();
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <div className="w-full sm:w-80">
        <label htmlFor={searchId} className="sr-only">
          Search projects
        </label>
        <input
          id={searchId}
          type="search"
          value={search}
          placeholder="Search projects"
          onChange={(event) => {
            onSearch(event.target.value);
          }}
          className="block min-h-11 w-full rounded-control border border-field bg-surface px-3 py-2 text-base text-ink focus:border-thread focus:ring-4 focus:ring-sky/30"
        />
      </div>
      <div
        role="group"
        aria-label="Show"
        className="inline-flex overflow-hidden rounded-control border border-field bg-surface"
      >
        {STATUS_OPTIONS.map((option) => {
          const pressed = option.value === status;
          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={pressed}
              onClick={() => {
                onStatus(option.value);
              }}
              className={`min-h-11 px-4 text-sm font-semibold focus-visible:ring-4 focus-visible:ring-sky/30 ${
                pressed ? "bg-navy text-white" : "text-ink hover:bg-wash"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
