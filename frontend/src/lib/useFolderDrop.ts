import { useState } from "react";

import { errorMessage } from "../api/client";
import { useFilePattern, useMoveFiledPattern, useMoveProject } from "../api/queries";
import type { DragItem } from "./dragData";

export interface Outcome {
  ok: boolean;
  text: string;
}

/**
 * What happens when a pattern or folder is dropped on a folder, as in Google Drive:
 * a pattern dragged out of a project moves to the new one; a pattern dragged from
 * a list of all patterns is added to it; a folder goes inside it.
 * Also used by the Move and Add menus, so touch and keyboard do the same thing.
 */
export function useFolderDrop(initial: Outcome | null = null) {
  const filePattern = useFilePattern();
  const movePattern = useMoveFiledPattern();
  const moveProject = useMoveProject();
  const [outcome, setOutcome] = useState<Outcome | null>(initial);

  const report = async (work: () => Promise<unknown>, done: string, failed: string) => {
    setOutcome(null);
    try {
      await work();
      setOutcome({ ok: true, text: done });
    } catch (error) {
      setOutcome({ ok: false, text: `${failed} ${errorMessage(error)}` });
    }
  };

  const drop = async (item: DragItem, target: { id: number | null; name: string }) => {
    if (item.kind === "project") {
      if (item.projectId === target.id) return;
      await report(
        () => moveProject.mutateAsync({ projectId: item.projectId, parentId: target.id }),
        `Moved “${item.name}” to ${target.id === null ? "Projects" : `“${target.name}”`}.`,
        `“${item.name}” wasn’t moved.`,
      );
      return;
    }
    // Patterns live in projects, not at the top of Projects.
    if (target.id === null || item.fromProjectId === target.id) return;
    const toProjectId = target.id;
    if (item.fromProjectId === null) {
      await report(
        () => filePattern.mutateAsync({ projectId: toProjectId, patternId: item.patternId }),
        `Added “${item.title}” to “${target.name}”.`,
        `“${item.title}” wasn’t added to “${target.name}”.`,
      );
    } else {
      const fromProjectId = item.fromProjectId;
      await report(
        () => movePattern.mutateAsync({ fromProjectId, toProjectId, patternId: item.patternId }),
        `Moved “${item.title}” to “${target.name}”.`,
        `“${item.title}” wasn’t moved.`,
      );
    }
  };

  return { drop, outcome, setOutcome };
}
