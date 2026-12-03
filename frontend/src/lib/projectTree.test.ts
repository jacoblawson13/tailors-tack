import type { OwnProject } from "../api/client";
import { folderAndInside, folderPath, projectTree } from "./projectTree";

const project = (id: number, name: string, parent_id: number | null = null): OwnProject => ({
  id,
  name,
  parent_id,
  pattern_count: 0,
  steps_done: 0,
  steps_total: 0,
  folder_count: 0,
  available_offline: false,
  created_at: "2026-10-28T00:00:00Z",
  deleted_at: null,
  purge_at: null,
});

const projects = [
  project(1, "Sewing"),
  project(2, "Dresses", 1),
  project(3, "Linen dress", 2),
  project(4, "Coats"),
  project(5, "Blouses", 1),
];

describe("projectTree", () => {
  it("lists each folder before the folders inside it, alphabetically at every level", () => {
    expect(projectTree(projects).map((r) => [r.project.name, r.depth])).toEqual([
      ["Coats", 0],
      ["Sewing", 0],
      ["Blouses", 1],
      ["Dresses", 1],
      ["Linen dress", 2],
    ]);
  });

  it("shows a project whose folder is missing from the list at the top level", () => {
    expect(projectTree([project(9, "Orphan", 42)])).toEqual([
      { project: project(9, "Orphan", 42), depth: 0 },
    ]);
  });
});

describe("folderAndInside", () => {
  it("finds a folder and every folder within it, at any depth", () => {
    expect(folderAndInside(projects, 1)).toEqual(new Set([1, 2, 3, 5]));
    expect(folderAndInside(projects, 4)).toEqual(new Set([4]));
  });
});

describe("folderPath", () => {
  it("names the folders above a project, outermost first", () => {
    expect(folderPath(projects, project(3, "Linen dress", 2))).toBe("Sewing › Dresses");
    expect(folderPath(projects, project(4, "Coats"))).toBe("");
  });
});
