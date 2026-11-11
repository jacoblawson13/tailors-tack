import { useState } from "react";
import { NavLink, useLocation } from "react-router";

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
  const [opened, setOpened] = useState<Set<number>>(readOpened);
  const location = useLocation();
  const all = projects.data?.items ?? [];
  const rows = projectTree(all);
  const parentIds = new Set(all.map((p) => p.parent_id).filter((id) => id !== null));
  // The folder being viewed always shows, so its parents open with it.
  const currentId = Number(/^\/projects\/(\d+)/.exec(location.pathname)?.[1] ?? NaN);
  const open = new Set(opened);
  const byId = new Map(all.map((p) => [p.id, p]));
  let parent = byId.get(currentId)?.parent_id ?? null;
  while (parent !== null && !open.has(parent)) {
    open.add(parent);
    parent = byId.get(parent)?.parent_id ?? null;
  }
  // Rows come in reading order, so a closed folder hides every deeper row after it.
  const visible: typeof rows = [];
  let hideDeeperThan: number | null = null;
  for (const row of rows) {
    if (hideDeeperThan !== null && row.depth > hideDeeperThan) continue;
    hideDeeperThan = null;
    visible.push(row);
    if (parentIds.has(row.project.id) && !open.has(row.project.id)) hideDeeperThan = row.depth;
  }
  const toggle = (id: number) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpened(next);
    saveOpened(next);
  };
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
        {visible.map(({ project, depth }) => (
          <TreeRow
            key={project.id}
            project={project}
            depth={depth}
            onDrop={onDrop}
            expanded={parentIds.has(project.id) ? open.has(project.id) : undefined}
            onToggle={() => {
              toggle(project.id);
            }}
          />
        ))}
      </ul>
    </nav>
  );
}

const OPENED_KEY = "folder-tree-open";

/** Folders she left open in the tree, remembered in this browser. */
function readOpened(): Set<number> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(OPENED_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "number") : []);
  } catch {
    return new Set();
  }
}

function saveOpened(opened: Set<number>): void {
  try {
    window.localStorage.setItem(OPENED_KEY, JSON.stringify([...opened]));
  } catch {
    // Private browsing can refuse storage; the tree still opens and closes.
  }
}

function TreeRow({
  project,
  depth,
  onDrop,
  expanded,
  onToggle,
}: {
  project: OwnProject;
  depth: number;
  onDrop: (item: DragItem, target: { id: number | null; name: string }) => void;
  /** Whether its folders show; undefined when it has none. */
  expanded: boolean | undefined;
  onToggle: () => void;
}) {
  const target = useDropTarget((item) => {
    onDrop(item, { id: project.id, name: project.name });
  });
  return (
    <li
      {...target.handlers}
      style={{ paddingLeft: `${String(depth * 0.75)}rem` }}
      className={`flex items-center ${target.over ? "rounded-control ring-2 ring-sky" : ""}`}
    >
      {expanded === undefined ? (
        <span aria-hidden="true" className="w-6 shrink-0" />
      ) : (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`Folders in ${project.name}`}
          className="flex size-6 shrink-0 items-center justify-center rounded text-navy hover:bg-wash"
          onClick={onToggle}
        >
          <span
            aria-hidden="true"
            className={`inline-block text-xs transition-transform ${expanded ? "rotate-90" : ""}`}
          >
            ▸
          </span>
        </button>
      )}
      <NavLink to={`/projects/${String(project.id)}`} end className={rowClass}>
        <FolderIcon className="size-5 shrink-0" />
        <span className="truncate">{project.name}</span>
      </NavLink>
    </li>
  );
}
