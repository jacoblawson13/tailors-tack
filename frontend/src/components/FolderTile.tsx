import { useState, type DragEvent, type ReactNode } from "react";
import { Link } from "react-router";

import type { OwnProject } from "../api/client";
import { isOurDrag, readDrag, type DragItem } from "../lib/dragData";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { formatDay, formatPrice } from "../lib/finished";
import { FolderIcon } from "./icons";
import { stepsLabel } from "./ProjectChecklist";

/** "2 patterns": how many files are in a project. */
export function contentsLabel(project: OwnProject): string {
  return `${String(project.pattern_count)} ${project.pattern_count === 1 ? "pattern" : "patterns"}`;
}

/**
 * Drop-target behaviour for anything that stands for a project: a tile, a row in
 * the sidebar. `over` is true while one of our items is dragged over it.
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

/** A project's tile: open it, or drop a file dragged out of another project on it. */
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
        <span className="relative flex size-12 shrink-0 items-center justify-center rounded-2xl bg-wash ring-1 ring-sky/20">
          <FolderIcon className="size-8" />
          {project.is_complete && (
            <span
              aria-hidden="true"
              className="absolute -right-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-full border-2 border-white bg-success text-xs font-bold text-white"
            >
              ✓
            </span>
          )}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="block font-semibold break-words text-ink">{project.name}</span>
            {badge}
          </span>
          {project.is_complete && project.completed_on ? (
            // Sprint 5 feature 2: a finished make shows when it was done and what it sold
            // for in place of its counts. The words carry the meaning, not the green.
            <>
              <span className="block text-sm font-semibold text-success">
                <span aria-hidden="true">✓ </span>Completed {formatDay(project.completed_on)}
              </span>
              <span className="block text-sm text-muted">
                {project.sale_price_cents === null
                  ? "No sale price"
                  : `Sold for ${formatPrice(project.sale_price_cents)}`}
              </span>
            </>
          ) : (
            <>
              <span className="block text-sm text-muted">{contentsLabel(project)}</span>
              {/* Left out for a project with no steps, and for downloads saved before checklists. */}
              {project.steps_total > 0 && (
                <span className="block text-sm text-muted">
                  {stepsLabel(project.steps_done, project.steps_total)}
                </span>
              )}
            </>
          )}
        </span>
      </Link>
      {target.over && <span className="sr-only">Drop to put it in {project.name}</span>}
      {menuItems.length > 0 && <MenuButton menu={menu} label={`More for ${project.name}`} />}
      {menu.open && <ActionMenu menu={menu} label={project.name} items={menuItems} />}
    </li>
  );
}
