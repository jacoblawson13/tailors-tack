import type { OwnProject } from "../api/client";
import { byName } from "./projectOrder";

const project = (id: number, name: string): OwnProject => ({
  id,
  name,
  pattern_count: 0,
  is_complete: false,
  completed_on: null,
  sale_price_cents: null,
  steps_done: 0,
  steps_total: 0,
  available_offline: false,
  created_at: "2026-10-28T00:00:00Z",
  deleted_at: null,
  purge_at: null,
});

describe("byName", () => {
  it("lists projects alphabetically, ignoring case", () => {
    const sorted = byName([project(1, "sewing"), project(2, "Coats"), project(3, "Aprons")]);

    expect(sorted.map((p) => p.name)).toEqual(["Aprons", "Coats", "sewing"]);
  });

  it("keeps two projects with the same name in the order they were made", () => {
    const sorted = byName([project(7, "Lining"), project(3, "Lining")]);

    expect(sorted.map((p) => p.id)).toEqual([3, 7]);
  });
});
