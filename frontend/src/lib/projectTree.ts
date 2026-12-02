import type { OwnProject } from "../api/client";

/** One project in the folder tree, with how deep it sits (0 for the top level). */
export interface TreeRow {
  project: OwnProject;
  depth: number;
}

const byName = (a: OwnProject, b: OwnProject) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id;

/**
 * Her projects as a folder tree, flattened in reading order: each folder, then
 * the folders inside it, alphabetically at every level. A project whose folder is
 * not in the list (more than one page of projects) is shown at the top level.
 */
export function projectTree(projects: readonly OwnProject[]): TreeRow[] {
  const ids = new Set(projects.map((p) => p.id));
  const children = new Map<number | null, OwnProject[]>();
  for (const project of projects) {
    const parent =
      project.parent_id !== null && ids.has(project.parent_id) ? project.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), project]);
  }
  const rows: TreeRow[] = [];
  const visit = (parent: number | null, depth: number) => {
    for (const project of (children.get(parent) ?? []).sort(byName)) {
      rows.push({ project, depth });
      visit(project.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

/** The ids of a folder and every folder inside it, at any depth. */
export function folderAndInside(projects: readonly OwnProject[], projectId: number): Set<number> {
  const found = new Set([projectId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const project of projects) {
      if (project.parent_id !== null && found.has(project.parent_id) && !found.has(project.id)) {
        found.add(project.id);
        grew = true;
      }
    }
  }
  return found;
}

/** "Sewing › Dresses": the folders above a project in the tree, for screen readers. */
export function folderPath(projects: readonly OwnProject[], project: OwnProject): string {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const names: string[] = [];
  let parent = project.parent_id === null ? undefined : byId.get(project.parent_id);
  while (parent && names.length < projects.length) {
    names.unshift(parent.name);
    parent = parent.parent_id === null ? undefined : byId.get(parent.parent_id);
  }
  return names.join(" › ");
}

/**
 * The projects a file can be added to: only top-level projects, never a folder
 * inside one (Jacob, 2026-12-02), alphabetically. `keep` names folders to list
 * anyway, such as one the file is already in, so it can still be taken out.
 */
export function addableProjects(
  projects: readonly OwnProject[],
  keep: ReadonlySet<number> = new Set(),
): OwnProject[] {
  return projects.filter((p) => p.parent_id === null || keep.has(p.id)).sort(byName);
}
