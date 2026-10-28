import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { errorMessage } from "../api/client";
import { useTopProjects } from "../api/queries";
import { Button } from "../components/Button";
import { FolderTile } from "../components/FolderTile";
import { NewProjectForm } from "../components/NewProjectForm";
import { OutcomeLine } from "../components/Outcome";
import { ProjectsShell, useItemMenus } from "../components/ProjectsShell";
import { useFolderDrop, type Outcome } from "../lib/useFolderDrop";
import { useOnlineStatus } from "../lib/useOnlineStatus";

export const linkButton =
  "inline-flex min-h-11 items-center rounded-control border border-field bg-surface px-5 font-semibold text-ink hover:bg-wash";

/**
 * The top of her Projects, laid out like Google Drive (SCRUM-26): each project is
 * a folder that holds patterns and other folders. Drag a pattern or folder onto a
 * folder to put it there, or use its ⋯ menu.
 */
export function ProjectsPage() {
  const online = useOnlineStatus();
  const [params, setParams] = useSearchParams();
  const projects = useTopProjects();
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 id="projects-heading" className="text-2xl font-semibold">
            Projects
          </h1>
          {online && (
            <div className="flex flex-wrap gap-2">
              <Link to="/projects/all" className={linkButton}>
                View all patterns
              </Link>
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
        <p className="mt-1 text-muted">
          Each project is a folder for the patterns you’re making it from. A pattern can be in as
          many projects as you like.
        </p>

        {!online && (
          <p role="status" className="mt-4 text-sm text-muted">
            Projects need a connection. Reconnect to see or start them.
          </p>
        )}

        {online && adding && (
          <div className="mt-6">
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
              <div className="rounded-card border border-dashed border-line p-8 text-center">
                <h2 className="text-lg font-semibold">No projects yet</h2>
                <p className="mt-2 text-muted">
                  Press New project to make a folder, then add patterns to it.
                </p>
              </div>
            ) : (
              <>
                <h2 className="sr-only">Folders</h2>
                <ul
                  aria-label="Folders"
                  className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3"
                >
                  {projects.data.items.map((project) => (
                    <FolderTile
                      key={project.id}
                      project={project}
                      onDrop={(item) => void folders.drop(item, project)}
                      menuItems={menus.folderMenu(project)}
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
