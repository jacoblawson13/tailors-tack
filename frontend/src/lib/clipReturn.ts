/**
 * "Back to clips" (backlog item 8, team addition): the router state a library
 * "Show in PDF" link carries to the pattern, and the state the pattern's
 * "Back to clips" carries home, so the library can bring that clip back into view.
 * Router state is anything another page put there, so each reader checks its shape.
 */

/** Sent with a library "Show in PDF": the results she came from, and which clip. */
export interface CameFromLibrary {
  backToClips: { from: string; clipId: number };
}

/** Sent with "Back to clips" to the library: the clip to bring into view. */
export interface ReturningToClip {
  focusClipId: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export function readCameFromLibrary(state: unknown): CameFromLibrary["backToClips"] | null {
  if (!isRecord(state) || !isRecord(state.backToClips)) return null;
  const { from, clipId } = state.backToClips;
  // Only back into the app's own library, never to an address from elsewhere.
  if (typeof from !== "string" || !from.startsWith("/patterns")) return null;
  if (typeof clipId !== "number") return null;
  return { from, clipId };
}

export function readReturningToClip(state: unknown): number | null {
  if (!isRecord(state) || typeof state.focusClipId !== "number") return null;
  return state.focusClipId;
}
