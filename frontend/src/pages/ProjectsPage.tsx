import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import { errorMessage } from "../api/client";
import { useMyProjects } from "../api/queries";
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
  const projects = useMyProjects();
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
    if (params.has("new")) setParams({}, { replace: true });
  };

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

        {online && (
          <div className="mt-6">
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
