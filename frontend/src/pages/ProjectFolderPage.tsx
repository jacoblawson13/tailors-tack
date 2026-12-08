import { useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";

import { ApiError, errorMessage, type FiledPattern } from "../api/client";
import { useRemoveFolderFromProject } from "../api/patternFolders";
import { useProject, useProjectPatterns } from "../api/queries";
import { ActionMenu, MenuButton, useActionMenu } from "../components/ActionMenu";
import { AddPatternsDialog } from "../components/AddPatternsDialog";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button } from "../components/Button";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { PatternFolderIcon } from "../components/icons";
import { PatternFolderPreview } from "../components/PatternFolderPreview";
import { folderCover } from "../lib/folderCover";
import { ExportProject } from "../components/ExportProject";
import { OutcomeLine } from "../components/Outcome";
import { OfflineBadge } from "../components/OfflineBadge";
import { PatternTile } from "../components/PatternTile";
import { ProjectChecklist } from "../components/ProjectChecklist";
import { ProjectFinished } from "../components/ProjectFinished";
import { OfflineProjectFolder } from "./OfflineProjects";
import { PatternMaterialsEditor } from "../components/PatternMaterialsEditor";
import { ProjectsShell, useItemMenus } from "../components/ProjectsShell";
import { useFolderDrop, type Outcome } from "../lib/useFolderDrop";
import { useOnlineStatus } from "../lib/useOnlineStatus";

/** Inside one project: the files in it. */
export function ProjectFolderPage() {
  const id = Number(useParams().projectId);
  const online = useOnlineStatus();
  // Offline, a downloaded project opens from this device, read-only.
  if (!online) return <OfflineProjectFolder key={id} id={id} />;
  // A fresh page per project, so a message or open dialog never follows her into another.
  return <FolderPage key={id} id={id} />;
}

function FolderPage({ id }: { id: number }) {
  const project = useProject(id);
  const navigate = useNavigate();
  const arrived = (useLocation().state as { outcome?: Outcome } | null)?.outcome ?? null;
  const folders = useFolderDrop(arrived);
  // Deleting the project on screen goes back to Projects, with the message.
  const menus = useItemMenus(folders, (deletedId, text) => {
    if (deletedId !== id) return false;
    void navigate("/projects", { state: { outcome: { ok: true, text } } });
    return true;
  });
  const headerMenu = useActionMenu();
  const [choosing, setChoosing] = useState(false);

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
        <Breadcrumbs trail={[{ id: null, name: "Projects" }]} current={here.name} />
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
            <ExportProject projectId={here.id} />
          </div>
        </div>

        <OutcomeLine outcome={folders.outcome} />

        <ProjectChecklist projectId={here.id} />
        <ProjectFinished project={here} />

        <Contents projectId={here.id} projectName={here.name} menus={menus} />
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
  menus,
}: {
  projectId: number;
  projectName: string;
  menus: ReturnType<typeof useItemMenus>;
}) {
  const patterns = useProjectPatterns(projectId);
  const [params] = useSearchParams();
  const folderParam = Number(params.get("folder"));
  const openFolderId = Number.isInteger(folderParam) && folderParam >= 1 ? folderParam : null;

  if (patterns.isPending) {
    return (
      <p role="status" className="mt-6 text-muted">
        Loading what’s in this project…
      </p>
    );
  }
  if (patterns.isError) {
    return (
      <div role="alert" className="mt-6 space-y-3">
        <p>We couldn’t load what’s in this project. {errorMessage(patterns.error)}</p>
        <Button
          variant="secondary"
          disabled={patterns.isRefetching}
          onClick={() => void patterns.refetch()}
        >
          {patterns.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }
  if (patterns.data.items.length === 0) {
    return (
      <div className="mt-6 rounded-card border border-dashed border-line p-8 text-center">
        <h2 className="text-lg font-semibold">This project is empty</h2>
        <p className="mt-2 text-muted">
          Press Add from library to choose files you already have, or Upload here to add a new one.
        </p>
      </div>
    );
  }
  const tile = (filed: FiledPattern) => (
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
  );
  const grid = "mt-2 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3";

  // Files in a pattern folder show inside its card; the rest show on their own.
  const byFolder = new Map<number, { name: string; files: FiledPattern[] }>();
  const loose: FiledPattern[] = [];
  for (const filed of patterns.data.items) {
    if (filed.pattern_group_id === null || filed.pattern_group_id === undefined) {
      loose.push(filed);
      continue;
    }
    const entry = byFolder.get(filed.pattern_group_id) ?? {
      name: filed.pattern_group_name ?? "Pattern folder",
      files: [],
    };
    entry.files.push(filed);
    byFolder.set(filed.pattern_group_id, entry);
  }

  const open = openFolderId === null ? undefined : byFolder.get(openFolderId);
  if (open && openFolderId !== null) {
    return (
      <section aria-labelledby="project-folder-heading" className="mt-6">
        <Link
          to={`/projects/${String(projectId)}`}
          className="text-sm text-thread underline underline-offset-4"
        >
          ← {projectName}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <PatternFolderIcon className="size-8 shrink-0" />
          <h2 id="project-folder-heading" className="text-xl font-semibold break-words">
            {open.name}
          </h2>
        </div>
        <ul aria-label={`Files in ${open.name}`} className={grid}>
          {open.files.map(tile)}
        </ul>
      </section>
    );
  }

  return (
    <>
      {byFolder.size > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">Pattern folders</h2>
          <ul aria-label="Pattern folders" className={grid}>
            {[...byFolder].map(([folderId, folder]) => (
              <ProjectFolderCard
                key={folderId}
                projectId={projectId}
                folderId={folderId}
                name={folder.name}
                files={folder.files}
              />
            ))}
          </ul>
        </>
      )}
      {loose.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">
            {byFolder.size > 0 ? "Files on their own" : "Files"}
          </h2>
          <ul aria-label="Files" className={grid}>
            {loose.map(tile)}
          </ul>
        </>
      )}
    </>
  );
}

/** A pattern folder in a project: open it to see its files here, or take it out. */
function ProjectFolderCard({
  projectId,
  folderId,
  name,
  files,
}: {
  projectId: number;
  folderId: number;
  name: string;
  files: readonly FiledPattern[];
}) {
  const menu = useActionMenu();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const remove = useRemoveFolderFromProject();
  const to = `/projects/${String(projectId)}?folder=${String(folderId)}`;
  const sizes = [...new Set(files.map((f) => f.size).filter(Boolean))];
  return (
    <li className="min-w-0 rounded-card border border-sky/40 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <Link to={to} className="flex min-w-0 items-start gap-2 text-ink">
          <PatternFolderPreview
            coverId={folderCover(files.map((f) => ({ id: f.pattern_id, kind: f.pattern_kind })))}
          />
          <span className="min-w-0">
            <span className="block font-semibold break-words underline decoration-transparent underline-offset-4 hover:decoration-thread">
              {name}
            </span>
            <span className="block text-sm text-muted">
              {files.length} {files.length === 1 ? "file" : "files"}
              {sizes.length > 0 && ` · Size ${sizes.join(", ")}`}
            </span>
          </span>
        </Link>
        {!confirming && <MenuButton menu={menu} label={`More for ${name}`} />}
        {menu.open && (
          <ActionMenu
            menu={menu}
            label={name}
            items={[
              { label: "Open", onSelect: () => void navigate(to) },
              {
                label: "Remove from project…",
                onSelect: () => {
                  setConfirming(true);
                },
              },
            ]}
          />
        )}
      </div>
      {confirming && (
        <div className="mt-2">
          <ConfirmPanel
            message={`Take “${name}” out of this project? Its files stay in your Pattern Library.`}
            confirmLabel="Remove"
            pendingLabel="Removing…"
            isPending={remove.isPending}
            error={remove.isError ? errorMessage(remove.error) : undefined}
            onConfirm={() => {
              remove.mutate({ projectId, folderId });
            }}
            onCancel={() => {
              setConfirming(false);
              remove.reset();
            }}
          />
        </div>
      )}
    </li>
  );
}
