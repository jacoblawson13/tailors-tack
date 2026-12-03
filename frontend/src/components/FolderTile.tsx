import { useState, type DragEvent, type ReactNode } from "react";
import { Link } from "react-router";

import type { OwnProject } from "../api/client";
import { isOurDrag, readDrag, startDrag, type DragItem } from "../lib/dragData";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { FolderIcon } from "./icons";
import { stepsLabel } from "./ProjectChecklist";

/** "2 patterns · 1 folder": what is directly inside a project. */
export function contentsLabel(project: OwnProject): string {
  const parts = [
    `${String(project.pattern_count)} ${project.pattern_count === 1 ? "pattern" : "patterns"}`,
  ];
  if (project.folder_count > 0)
    parts.push(
      `${String(project.folder_count)} ${project.folder_count === 1 ? "folder" : "folders"}`,
    );
  return parts.join(" · ");
}

/**
 * Drop-target behaviour for anything that stands for a folder: a tile, a row in
 * the folder tree. `over` is true while one of our items is dragged over it.
 */
export function useDropTarget(onDrop: (item: DragItem) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!isOurDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: () => {
        setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        const item = readDrag(event.dataTransfer);
        if (!item) return;
        event.preventDefault();
        onDrop(item);
      },
    },
  };
}

/** A project shown as a folder: open it, drop patterns or folders on it, or drag it. */
export function FolderTile({
  project,
  onDrop,
  menuItems,
  badge,
}: {
  project: OwnProject;
  /** Left out where nothing can be dropped, such as while offline. */
  onDrop?: (item: DragItem) => void;
  menuItems: MenuItem[];
  /** The green download circle, when the project is kept offline. */
  badge?: ReactNode;
}) {
  const menu = useActionMenu();
  const target = useDropTarget((item) => onDrop?.(item));
  return (
    <li
      draggable={Boolean(onDrop)}
      onDragStart={(event) => {
        startDrag(event.dataTransfer, {
          kind: "project",
          projectId: project.id,
          name: project.name,
        });
      }}
      onContextMenu={(event) => {
        if (menuItems.length === 0) return;
        event.preventDefault();
        menu.openAt(event.clientX, event.clientY);
      }}
      {...(onDrop ? target.handlers : {})}
      className={`group flex items-center gap-2 rounded-2xl border bg-white p-4 shadow-[0_3px_15px_rgb(7_70_106/0.05)] transition-all hover:-translate-y-0.5 hover:border-sky/60 hover:shadow-[0_8px_24px_rgb(7_70_106/0.10)] focus-within:border-thread ${
        target.over ? "border-2 border-sky bg-wash" : "border-line"
      }`}
    >
      <Link
        to={`/projects/${String(project.id)}`}
        draggable={false}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-control py-1.5"
      >
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-wash ring-1 ring-sky/20">
          <FolderIcon className="size-8" />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="block font-semibold break-words text-ink">{project.name}</span>
            {badge}
          </span>
          <span className="block text-sm text-muted">{contentsLabel(project)}</span>
          {/* Left out for a project with no steps, and for downloads saved before checklists. */}
          {project.steps_total > 0 && (
            <span className="block text-sm text-muted">
              {stepsLabel(project.steps_done, project.steps_total)}
            </span>
          )}
        </span>
      </Link>
      {target.over && <span className="sr-only">Drop to put it in {project.name}</span>}
      {menuItems.length > 0 && <MenuButton menu={menu} label={`More for ${project.name}`} />}
      {menu.open && <ActionMenu menu={menu} label={project.name} items={menuItems} />}
    </li>
  );
}
