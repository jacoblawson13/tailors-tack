import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { errorMessage, type OwnProject } from "../api/client";
import { useMyProjects, useUnfilePattern } from "../api/queries";
import { useOfflineDownloads } from "../api/useOfflineDownloads";
import { folderAndInside } from "../lib/projectTree";
import type { useFolderDrop } from "../lib/useFolderDrop";
import type { MenuItem } from "./ActionMenu";
import { AssignProjectsDialog } from "./AssignProjectsDialog";
import { ChooseFolderDialog } from "./ChooseFolderDialog";
import { DeleteProjectDialog } from "./DeleteProjectDialog";
import { EditSizeDialog } from "./EditSizeDialog";
import { ProjectsSidebar } from "./ProjectsSidebar";
import { PrintDialog } from "./PrintDialog";
import { RenameProjectDialog } from "./RenameProjectDialog";

/** The Projects section: the folder tree on the left, the page on the right. */
export function ProjectsShell({
  folders,
  children,
}: {
  folders: ReturnType<typeof useFolderDrop>;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3 xl:gap-4">
      <ProjectsSidebar onDrop={(item, target) => void folders.drop(item, target)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

type Open =
  | { kind: "rename"; project: Pick<OwnProject, "id" | "name"> }
  | { kind: "move-folder"; project: Pick<OwnProject, "id" | "name"> }
  | { kind: "delete"; project: Pick<OwnProject, "id" | "name"> }
  | { kind: "move-pattern"; patternId: number; title: string; fromProjectId: number }
  | { kind: "assign"; patternId: number; title: string }
  | { kind: "print"; patternId: number; title: string }
  | {
      kind: "size";
      patternId: number;
      title: string;
      size: string | null;
      project: { id: number; name: string };
    };

/**
 * The ⋯ and right-click menus for folders and patterns in the Projects section,
 * and the windows they open. Every menu action does what a drag would, so iPad and
 * keyboard users can do everything without dragging.
 */
export function useItemMenus(
  folders: ReturnType<typeof useFolderDrop>,
  /** Called instead of showing the message here, when the folder on screen was deleted. */
  onDeletedHere?: (projectId: number, message: string) => boolean,
) {
  const navigate = useNavigate();
  const all = useMyProjects();
  const unfile = useUnfilePattern();
  const downloads = useOfflineDownloads();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => {
    setOpen(null);
  };
  const saved = (text: string) => {
    setOpen(null);
    folders.setOutcome({ ok: true, text });
  };

  /** "Make available offline" or "Remove download", when it applies. */
  const offlineItem = (kind: "project" | "file", id: number): MenuItem[] => {
    const item = downloads.menuItem(kind, id);
    return item ? [item] : [];
  };

  const folderMenu = (project: OwnProject): MenuItem[] => [
    {
      label: "Open",
      onSelect: () => void navigate(`/projects/${String(project.id)}`),
    },
    ...offlineItem("project", project.id),
    {
      label: "Rename…",
      onSelect: () => {
        setOpen({ kind: "rename", project });
      },
    },
    {
      label: "Move to…",
      onSelect: () => {
        setOpen({ kind: "move-folder", project });
      },
    },
    {
      label: "Delete…",
      onSelect: () => {
        setOpen({ kind: "delete", project });
      },
    },
  ];

  const patternMenu = (
    pattern: { id: number; title: string; size: string | null },
    inProject: { id: number; name: string },
  ): MenuItem[] => [
    {
      label: "Open",
      onSelect: () =>
        void navigate(`/patterns/${String(pattern.id)}?project=${String(inProject.id)}`),
    },
    {
      label: "Print",
      onSelect: () => {
        setOpen({ kind: "print", patternId: pattern.id, title: pattern.title });
      },
    },
    ...offlineItem("file", pattern.id),
    {
      label: "Add to projects…",
      onSelect: () => {
        setOpen({ kind: "assign", patternId: pattern.id, title: pattern.title });
      },
    },
    {
      label: "Change size…",
      onSelect: () => {
        setOpen({
          kind: "size",
          patternId: pattern.id,
          title: pattern.title,
          size: pattern.size,
          project: inProject,
        });
      },
    },
    {
      label: "Move to…",
      onSelect: () => {
        setOpen({
          kind: "move-pattern",
          patternId: pattern.id,
          title: pattern.title,
          fromProjectId: inProject.id,
        });
      },
    },
    {
      label: "Remove from this project",
      onSelect: () => {
        folders.setOutcome(null);
        unfile.mutate(
          { projectId: inProject.id, patternId: pattern.id },
          {
            onSuccess: () => {
              folders.setOutcome({
                ok: true,
                text: `Took “${pattern.title}” out of “${inProject.name}”. It’s still in your library.`,
              });
            },
            onError: (error) => {
              folders.setOutcome({
                ok: false,
                text: `“${pattern.title}” wasn’t taken out. ${errorMessage(error)}`,
              });
            },
          },
        );
      },
    },
  ];

  const dialog =
    open?.kind === "delete" ? (
      <DeleteProjectDialog
        project={open.project}
        onClose={close}
        onDeleted={(message) => {
          if (onDeletedHere?.(open.project.id, message)) return;
          saved(message);
        }}
      />
    ) : open?.kind === "rename" ? (
      <RenameProjectDialog project={open.project} onClose={close} onSaved={saved} />
    ) : open?.kind === "move-folder" ? (
      <ChooseFolderDialog
        title={`Move “${open.project.name}”`}
        allowTop
        exclude={folderAndInside(all.data?.items ?? [], open.project.id)}
        onClose={close}
        onChoose={(target) => {
          close();
          void folders.drop(
            { kind: "project", projectId: open.project.id, name: open.project.name },
            target,
          );
        }}
      />
    ) : open?.kind === "move-pattern" ? (
      <ChooseFolderDialog
        title={`Move “${open.title}”`}
        allowTop={false}
        topLevelOnly
        exclude={new Set([open.fromProjectId])}
        onClose={close}
        onChoose={(target) => {
          close();
          void folders.drop(
            {
              kind: "pattern",
              patternId: open.patternId,
              title: open.title,
              fromProjectId: open.fromProjectId,
            },
            target,
          );
        }}
      />
    ) : open?.kind === "size" ? (
      <EditSizeDialog
        projectId={open.project.id}
        projectName={open.project.name}
        patternId={open.patternId}
        patternTitle={open.title}
        size={open.size}
        onClose={close}
        onSaved={saved}
      />
    ) : open?.kind === "print" ? (
      <PrintDialog patternId={open.patternId} title={open.title} onClose={close} />
    ) : open?.kind === "assign" ? (
      <AssignProjectsDialog
        patternId={open.patternId}
        title={open.title}
        onClose={close}
        onSaved={saved}
      />
    ) : null;

  return { folderMenu, patternMenu, dialog, downloads };
}
