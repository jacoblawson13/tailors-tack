import type { PatternKind } from "./patternKind";

/**
 * The file whose first page stands for a folder: its first Pattern file, else its
 * first file (oldest id). Mirrors `cover_pattern_id` from the API, for lists that
 * only have the files, such as a project's contents.
 */
export function folderCover(
  files: readonly { id: number; kind: PatternKind }[],
): number | undefined {
  const byAge = [...files].sort((a, b) => a.id - b.id);
  return (byAge.find((f) => f.kind === "pattern") ?? byAge[0])?.id;
}
