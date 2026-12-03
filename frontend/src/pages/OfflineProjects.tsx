import { useNavigate } from "react-router";

import { useOfflineDownloads } from "../api/useOfflineDownloads";
import type { MenuItem } from "../components/ActionMenu";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { FolderTile } from "../components/FolderTile";
import { OfflineBadge } from "../components/OfflineBadge";
import { PatternTile } from "../components/PatternTile";
import { SavedChecklist } from "../components/ProjectChecklist";

/**
 * Projects while offline: only the projects she made available offline, read-only,
 * as they were when last downloaded. Changes wait until she reconnects.
 */
export function OfflineProjectsList() {
  const downloads = useOfflineDownloads();
  const navigate = useNavigate();
  // Each project she chose, not the folders inside it (those open from the project).
  const chosen = [...(downloads.savedProjects?.values() ?? [])]
    .filter((record) => record.chosenId === record.projectId)
    .sort((left, right) => left.project.name.localeCompare(right.project.name));

  if (chosen.length === 0) {
    return (
      <div className="mt-6 rounded-3xl border border-dashed border-line bg-white p-10 text-center shadow-sm">
        <h2 className="text-lg font-semibold">No projects on this device</h2>
        <p className="mt-2 text-muted">
          While online, choose Make available offline from a project’s ⋯ menu to read it here
          without a connection.
        </p>
      </div>
    );
  }
  return (
    <>
      <p role="status" className="mt-4 text-sm text-muted">
        Showing the projects downloaded to this device. Changes need a connection.
      </p>
      <h2 className="sr-only">Folders</h2>
      <ul
        aria-label="Folders"
        className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4"
      >
        {chosen.map(({ project }) => (
          <FolderTile
            key={project.id}
            project={project}
            badge={<OfflineBadge status={downloads.projectStatus(project.id)} />}
            menuItems={offlineMenu(
              () => void navigate(`/projects/${String(project.id)}`),
              downloads.menuItem("project", project.id),
            )}
          />
        ))}
      </ul>
    </>
  );
}

/** Inside a downloaded project while offline. */
export function OfflineProjectFolder({ id }: { id: number }) {
  const downloads = useOfflineDownloads();
  const navigate = useNavigate();
  const record = downloads.savedProjects?.get(id);

  if (!downloads.savedProjects) {
    return (
      <p role="status" className="text-muted">
        Loading this project…
      </p>
    );
  }
  if (!record) {
    return (
      <section aria-labelledby="folder-heading">
        <h1 id="folder-heading" className="text-2xl font-semibold">
          Not on this device
        </h1>
        <p className="mt-2 text-muted">
          This project wasn’t made available offline. Reconnect to open it.
        </p>
      </section>
    );
  }

  const { project, folders, files } = record;
  // The breadcrumb starts at the project she downloaded; folders above it aren't saved.
  const from = project.path.findIndex((crumb) => crumb.id === record.chosenId);
  const trail = from >= 0 ? project.path.slice(from) : [];
  return (
    <section aria-labelledby="folder-heading">
      <Breadcrumbs trail={[{ id: null, name: "Projects" }, ...trail]} current={project.name} />
      <div className="mt-2 flex items-center gap-2">
        <h1 id="folder-heading" className="text-2xl font-semibold break-words">
          {project.name}
        </h1>
        <OfflineBadge status={downloads.projectStatus(project.id)} />
      </div>
      <p role="status" className="mt-2 text-sm text-muted">
        Downloaded {new Date(record.savedAt).toLocaleString()}. Changes need a connection.
      </p>
      <SavedChecklist steps={record.steps} />
      {folders.length === 0 && files.length === 0 && (
        <p className="mt-6 text-muted">This project was empty when it was downloaded.</p>
      )}
      {folders.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">Folders</h2>
          <ul
            aria-label="Folders"
            className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3"
          >
            {folders.map((folder) => (
              <FolderTile
                key={folder.id}
                project={folder}
                badge={<OfflineBadge status={downloads.projectStatus(folder.id)} />}
                menuItems={[]}
              />
            ))}
          </ul>
        </>
      )}
      {files.length > 0 && (
        <>
          <h2 className="mt-6 text-lg font-semibold">Files</h2>
          <ul
            aria-label="Files"
            className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3"
          >
            {files.map((filed) => (
              <PatternTile
                key={filed.pattern_id}
                patternId={filed.pattern_id}
                title={filed.pattern_title}
                kind={filed.pattern_kind}
                kindName={filed.pattern_kind_name}
                detail={`Size ${filed.size ?? "not recorded"}`}
                fromProjectId={project.id}
                badge={<OfflineBadge status={downloads.fileStatus(filed.pattern_id)} />}
                menuItems={offlineMenu(
                  () =>
                    void navigate(
                      `/patterns/${String(filed.pattern_id)}?project=${String(project.id)}`,
                    ),
                  downloads.menuItem("file", filed.pattern_id),
                )}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function offlineMenu(open: () => void, offline: MenuItem | null): MenuItem[] {
  return [{ label: "Open", onSelect: open }, ...(offline ? [offline] : [])];
}
