import type { OwnProject } from "../api/client";

/** Her projects alphabetically, ignoring case, as every project picker lists them. */
export function byName(projects: readonly OwnProject[]): OwnProject[] {
  return [...projects].sort(
    (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
  );
}
