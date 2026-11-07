/** An offline Leave cannot reach the server; remember the reset on this device. */
const keyFor = (ownerId: number, patternId: number): string =>
  `reader-open-at-start:v1:${String(ownerId)}:${String(patternId)}`;

export function shouldOpenAtStart(ownerId: number | undefined, patternId: number): boolean {
  if (ownerId === undefined) return false;
  try {
    return localStorage.getItem(keyFor(ownerId, patternId)) === "1";
  } catch {
    return false;
  }
}

export function markOpenAtStart(ownerId: number | undefined, patternId: number): void {
  if (ownerId === undefined) return;
  try {
    localStorage.setItem(keyFor(ownerId, patternId), "1");
  } catch {
    // The online reset still works when browser storage is blocked.
  }
}

export function clearOpenAtStart(ownerId: number | undefined, patternId: number): void {
  if (ownerId === undefined) return;
  try {
    localStorage.removeItem(keyFor(ownerId, patternId));
  } catch {
    // A failed storage clear must not block navigation.
  }
}
