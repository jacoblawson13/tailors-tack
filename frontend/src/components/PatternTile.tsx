import type { ReactNode } from "react";
import { Link } from "react-router";

import { startDrag } from "../lib/dragData";
import type { PatternKind } from "../lib/patternKind";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { KindBadge } from "./KindBadge";
import { PatternPreview } from "./PatternPreview";

/**
 * A pattern shown as a file in a project: open it, right-click or press ⋯ for
 * more, or drag it onto another project.
 */
export function PatternTile({
  patternId,
  title,
  detail,
  kind,
  kindName,
  fromProjectId,
  menuItems,
  badge,
  children,
}: {
  patternId: number;
  title: string;
  /** A second line, such as the designer or the size she cut. */
  detail: string;
  /** What the PDF is: pattern, instructions and so on. */
  kind: PatternKind;
  /** Her own name for an "other" PDF, if she gave one. */
  kindName: string | null;
  /** The project this tile is shown in. */
  fromProjectId: number;
  menuItems: MenuItem[];
  /** The green download circle, when the file is kept offline. */
  badge?: ReactNode;
  children?: ReactNode;
}) {
  const menu = useActionMenu();
  return (
    <li
      draggable
      onDragStart={(event) => {
        startDrag(event.dataTransfer, { kind: "pattern", patternId, title, fromProjectId });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        menu.openAt(event.clientX, event.clientY);
      }}
      className="rounded-card border border-line bg-surface p-3 shadow-card"
    >
      <div className="flex items-center gap-2">
        <Link
          // Opened from a project, the pattern shows that project's notes beside the PDF.
          to={`/patterns/${String(patternId)}?project=${String(fromProjectId)}`}
          draggable={false}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-control py-1"
        >
          <PatternPreview patternId={patternId} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="block font-semibold break-words text-thread underline underline-offset-4">
                {title}
              </span>
              {badge}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <KindBadge kind={kind} kindName={kindName} />
              {detail}
            </span>
          </span>
        </Link>
        <MenuButton menu={menu} label={`More for ${title}`} />
        {menu.open && <ActionMenu menu={menu} label={title} items={menuItems} />}
      </div>
      {children}
    </li>
  );
}
