import { NavLink } from "react-router";

import type { OwnProject } from "../api/client";
import { useMyProjects } from "../api/queries";
import type { DragItem } from "../lib/dragData";
import { projectTree } from "../lib/projectTree";
import { useDropTarget } from "./FolderTile";
import { FolderIcon } from "./icons";

const rowClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-2 ${
    isActive ? "bg-wash font-semibold text-navy" : "text-ink hover:bg-wash"
  }`;

/**
 * Google Drive's left-hand folder tree: every project, each a drop target, so a
 * pattern or folder can be dragged from the page onto any folder. On narrow
 * screens it is hidden; the ⋯ menus do the same jobs there.
 */
export function ProjectsSidebar({
  onDrop,
}: {
  onDrop: (item: DragItem, target: { id: number | null; name: string }) => void;
}) {
  const projects = useMyProjects();
  const top = useDropTarget((item) => {
    onDrop(item, { id: null, name: "Projects" });
  });
  return (
    <nav
      aria-label="Project folders"
      className="hidden w-44 shrink-0 self-start rounded-2xl border border-line bg-white/90 p-2 shadow-[0_4px_18px_rgb(7_70_106/0.04)] lg:sticky lg:top-[calc(var(--app-header-height)+1rem)] lg:block xl:w-48"
    >
      <p className="px-2 pb-2 pt-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
        Folders
      </p>
      <ul className="space-y-0.5">
        <li {...top.handlers} className={top.over ? "rounded-control ring-2 ring-sky" : ""}>
          <NavLink to="/projects" end className={rowClass}>
            <FolderIcon className="size-5 shrink-0" />
            Projects
          </NavLink>
        </li>
        {projects.data &&
          projectTree(projects.data.items).map(({ project, depth }) => (
            <TreeRow key={project.id} project={project} depth={depth} onDrop={onDrop} />
          ))}
      </ul>
    </nav>
  );
}

function TreeRow({
  project,
  depth,
  onDrop,
}: {
  project: OwnProject;
  depth: number;
  onDrop: (item: DragItem, target: { id: number | null; name: string }) => void;
}) {
  const target = useDropTarget((item) => {
    onDrop(item, { id: project.id, name: project.name });
  });
  return (
    <li
      {...target.handlers}
      style={{ paddingLeft: `${String((depth + 1) * 0.75)}rem` }}
      className={target.over ? "rounded-control ring-2 ring-sky" : ""}
    >
      <NavLink to={`/projects/${String(project.id)}`} end className={rowClass}>
        <FolderIcon className="size-5 shrink-0" />
        <span className="truncate">{project.name}</span>
      </NavLink>
    </li>
  );
}
