import { useState, type DragEvent } from "react";
import { Link } from "react-router";

import type { OwnProject } from "../api/client";
import { isOurDrag, readDrag, startDrag, type DragItem } from "../lib/dragData";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { FolderIcon } from "./icons";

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
}: {
  project: OwnProject;
  onDrop: (item: DragItem) => void;
  menuItems: MenuItem[];
}) {
  const menu = useActionMenu();
  const target = useDropTarget(onDrop);
  return (
    <li
      draggable
      onDragStart={(event) => {
        startDrag(event.dataTransfer, {
          kind: "project",
          projectId: project.id,
          name: project.name,
        });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        menu.openAt(event.clientX, event.clientY);
      }}
      {...target.handlers}
      className={`flex items-center gap-2 rounded-card border bg-surface p-3 shadow-card transition-colors ${
        target.over ? "border-2 border-sky bg-wash" : "border-line"
      }`}
    >
      <Link
        to={`/projects/${String(project.id)}`}
        draggable={false}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-control py-1"
      >
        <FolderIcon className="size-10 shrink-0" />
        <span className="min-w-0">
          <span className="block font-semibold break-words text-ink">{project.name}</span>
          <span className="block text-sm text-muted">{contentsLabel(project)}</span>
        </span>
      </Link>
      {target.over && <span className="sr-only">Drop to put it in {project.name}</span>}
      <MenuButton menu={menu} label={`More for ${project.name}`} />
      {menu.open && <ActionMenu menu={menu} label={project.name} items={menuItems} />}
    </li>
  );
}
