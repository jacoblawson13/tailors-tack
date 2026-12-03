import { useState } from "react";

import { errorMessage } from "../api/client";
import { useMoveFiledPattern } from "../api/queries";
import type { DragItem } from "./dragData";

export interface Outcome {
  ok: boolean;
  text: string;
}

/**
 * What happens when a file dragged out of a project is dropped on another project:
 * it moves there. Also used by the Move menu, so touch and keyboard do the same thing.
 */
export function useFolderDrop(initial: Outcome | null = null) {
  const movePattern = useMoveFiledPattern();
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

  const drop = async (item: DragItem, target: { id: number; name: string }) => {
    if (item.fromProjectId === target.id) return;
    const toProjectId = target.id;
    const fromProjectId = item.fromProjectId;
    await report(
      () => movePattern.mutateAsync({ fromProjectId, toProjectId, patternId: item.patternId }),
      `Moved “${item.title}” to “${target.name}”.`,
      `“${item.title}” wasn’t moved.`,
    );
  };

  return { drop, outcome, setOutcome };
}
