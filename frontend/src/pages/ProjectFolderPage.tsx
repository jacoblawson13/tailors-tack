import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { useProject, useProjectPatterns, useSubfolders } from "../api/queries";
import { ActionMenu, MenuButton, useActionMenu } from "../components/ActionMenu";
import { AddPatternsDialog } from "../components/AddPatternsDialog";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button } from "../components/Button";
import { FolderTile } from "../components/FolderTile";
import { NewProjectForm } from "../components/NewProjectForm";
import { OutcomeLine } from "../components/Outcome";
import { OfflineBadge } from "../components/OfflineBadge";
import { PatternTile } from "../components/PatternTile";
import { ProjectChecklist } from "../components/ProjectChecklist";
import { OfflineProjectFolder } from "./OfflineProjects";
import { PatternMaterialsEditor } from "../components/PatternMaterialsEditor";
import { ProjectsShell, useItemMenus } from "../components/ProjectsShell";
import { useFolderDrop, type Outcome } from "../lib/useFolderDrop";
import { useOnlineStatus } from "../lib/useOnlineStatus";

/** Inside one project: the folders and patterns in it, like a folder in Google Drive. */
export function ProjectFolderPage() {
  const id = Number(useParams().projectId);
  const online = useOnlineStatus();
  // Offline, a downloaded project opens from this device, read-only.
  if (!online) return <OfflineProjectFolder key={id} id={id} />;
  // A fresh page per folder, so a message or open form never follows her into another.
  return <FolderPage key={id} id={id} />;
}

function FolderPage({ id }: { id: number }) {
  const project = useProject(id);
  const navigate = useNavigate();
  const arrived = (useLocation().state as { outcome?: Outcome } | null)?.outcome ?? null;
  const folders = useFolderDrop(arrived);
  // Deleting the folder on screen goes up to the folder it was in, with the message.
  const menus = useItemMenus(folders, (deletedId, text) => {
    if (deletedId !== id) return false;
    const parent = project.data?.path.at(-1);
    void navigate(parent ? `/projects/${String(parent.id)}` : "/projects", {
      state: { outcome: { ok: true, text } },
    });
    return true;
  });
  const headerMenu = useActionMenu();
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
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

  if (project.isPending) {
    return (
      <p role="status" className="text-muted">
        Loading this project…
      </p>
    );
  }
  if (project.isError) {
    const missing = project.error instanceof ApiError && project.error.status === 404;
    return (
      <ProjectsShell folders={folders}>
        <Breadcrumbs trail={[{ id: null, name: "Projects" }]} current="Not found" />
        <div role="alert" className="mt-4 space-y-3">
          {missing ? (
            <>
              <h1 className="text-2xl font-semibold">Project not found</h1>
              <p>It may have been moved or deleted.</p>
            </>
          ) : (
            <>
              <p>We couldn’t load this project. {errorMessage(project.error)}</p>
              <Button
                variant="secondary"
                disabled={project.isRefetching}
                onClick={() => void project.refetch()}
              >
                {project.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </>
          )}
        </div>
      </ProjectsShell>
    );
  }

  const here = project.data;
  return (
    <ProjectsShell folders={folders}>
      <section aria-labelledby="folder-heading">
        <Breadcrumbs trail={[{ id: null, name: "Projects" }, ...here.path]} current={here.name} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-1">
            <h1 id="folder-heading" className="text-2xl font-semibold break-words">
              {here.name}
            </h1>
            <OfflineBadge status={menus.downloads.projectStatus(here.id)} />
            <MenuButton menu={headerMenu} label={`More for ${here.name}`} />
            {headerMenu.open && (
              <ActionMenu
                menu={headerMenu}
                label={here.name}
                items={menus.folderMenu(here).filter((item) => item.label !== "Open")}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                folders.setOutcome(null);
                setChoosing(true);
              }}
            >
              Add from library
            </Button>
            <Link
              to={`/patterns/new?project=${String(here.id)}`}
              className="inline-flex min-h-11 items-center rounded-control border border-field bg-surface px-5 font-semibold text-ink hover:bg-wash"
            >
              Upload here
            </Link>
            {!adding && (
              <Button
                ref={newButton}
                variant="secondary"
                onClick={() => {
                  folders.setOutcome(null);
                  setAdding(true);
                }}
              >
                New folder
              </Button>
            )}
          </div>
        </div>

        {adding && (
          <div className="mt-6">
            <NewProjectForm
              parentId={here.id}
              label={`New folder in ${here.name}`}
              onSaved={(created) => {
                setAdding(false);
                folders.setOutcome({
                  ok: true,
                  text: `Folder “${created.name}” saved in “${here.name}”.`,
                });
                focusNext.current = "outcome";
              }}
              onCancel={() => {
                setAdding(false);
                focusNext.current = "new";
              }}
            />
          </div>
        )}

        <OutcomeLine ref={outcomeRef} outcome={folders.outcome} />

        <ProjectChecklist projectId={here.id} />

        <Contents projectId={here.id} projectName={here.name} folders={folders} menus={menus} />
        {choosing && (
          <AddPatternsDialog
            projectId={here.id}
            projectName={here.name}
            onClose={() => {
              setChoosing(false);
            }}
            onSaved={(message) => {
              setChoosing(false);
              folders.setOutcome({ ok: true, text: message });
            }}
          />
        )}
        {menus.dialog}
      </section>
    </ProjectsShell>
  );
}

function Contents({
  projectId,
  projectName,
  folders,
  menus,
}: {
  projectId: number;
  projectName: string;
  folders: ReturnType<typeof useFolderDrop>;
  menus: ReturnType<typeof useItemMenus>;
}) {
  const subfolders = useSubfolders(projectId);
  const patterns = useProjectPatterns(projectId);

  if (subfolders.isPending || patterns.isPending) {
    return (
      <p role="status" className="mt-6 text-muted">
        Loading what’s in this project…
      </p>
    );
  }
  if (subfolders.isError || patterns.isError) {
    const retrying = subfolders.isRefetching || patterns.isRefetching;
    return (
      <div role="alert" className="mt-6 space-y-3">
        <p>
          We couldn’t load what’s in this project.{" "}
          {errorMessage(subfolders.error ?? patterns.error)}
        </p>
        <Button
          variant="secondary"
          disabled={retrying}
          onClick={() => {
            void subfolders.refetch();
            void patterns.refetch();
          }}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }
  if (subfolders.data.items.length === 0 && patterns.data.items.length === 0) {
    return (
      <div className="mt-6 rounded-card border border-dashed border-line p-8 text-center">
        <h2 className="text-lg font-semibold">This project is empty</h2>
        <p className="mt-2 text-muted">
          Press Add from library to choose files you already have, Upload here to add a new one, or
          drag a pattern onto this folder.
        </p>
      </div>
    );
  }
  return (
    <>
      {subfolders.data.items.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">Folders</h2>
          <ul
            aria-label="Folders"
            className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3"
          >
            {subfolders.data.items.map((folder) => (
              <FolderTile
                key={folder.id}
                project={folder}
                onDrop={(item) => void folders.drop(item, folder)}
                menuItems={menus.folderMenu(folder)}
                badge={<OfflineBadge status={menus.downloads.projectStatus(folder.id)} />}
              />
            ))}
          </ul>
        </>
      )}
      {patterns.data.items.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">Files</h2>
          <ul
            aria-label="Files"
            className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3"
          >
            {patterns.data.items.map((filed) => (
              <PatternTile
                key={filed.pattern_id}
                patternId={filed.pattern_id}
                title={filed.pattern_title}
                kind={filed.pattern_kind}
                kindName={filed.pattern_kind_name}
                detail={`Size ${filed.size ?? "not recorded"}`}
                fromProjectId={projectId}
                badge={<OfflineBadge status={menus.downloads.fileStatus(filed.pattern_id)} />}
                menuItems={menus.patternMenu(
                  { id: filed.pattern_id, title: filed.pattern_title, size: filed.size },
                  { id: projectId, name: projectName },
                )}
              >
                <PatternMaterialsEditor
                  key={`${String(filed.pattern_id)}:${JSON.stringify(filed.materials)}:${filed.material_notes}`}
                  projectId={projectId}
                  patternId={filed.pattern_id}
                  projectName={projectName}
                  materials={filed.materials}
                  materialNotes={filed.material_notes}
                />
              </PatternTile>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
