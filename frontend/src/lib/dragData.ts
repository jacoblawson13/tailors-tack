/**
 * What is being dragged onto a folder, carried in the drag's data under our own
 * type so a dragged link or file from elsewhere is never mistaken for it.
 */
export const DRAG_TYPE = "application/x-tailors-tack-item";

export type DragItem =
  | {
      kind: "pattern";
      patternId: number;
      title: string;
      /** The project it is being dragged out of; null from a list of all patterns. */
      fromProjectId: number | null;
    }
  | { kind: "project"; projectId: number; name: string };

export function startDrag(dataTransfer: DataTransfer, item: DragItem): void {
  dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
  // Patterns and folders always end up in the folder they are dropped on.
  dataTransfer.effectAllowed = "move";
}

/** Whether a drag over a folder is one of ours. Its data cannot be read until the drop. */
export function isOurDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(DRAG_TYPE);
}

export function readDrag(dataTransfer: DataTransfer): DragItem | null {
  try {
    const raw = dataTransfer.getData(DRAG_TYPE);
    return raw ? (JSON.parse(raw) as DragItem) : null;
  } catch {
    return null;
  }
}
