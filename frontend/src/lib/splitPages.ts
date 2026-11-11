/** Local preview and validation of PDF extraction ranges. The backend revalidates. */

export type PageRange = { start: number; end: number };
export type SplitMode = "keep" | "replace";
export type Method = "points" | "ranges";

function parsePositiveInt(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Preview exactly what the server will create; the server revalidates everything. */
export function preview(
  method: Method,
  text: string,
  pageCount: number,
  mode: SplitMode,
): { ranges: PageRange[]; error: string | null } {
  if (pageCount < 1) return { ranges: [], error: "The PDF has no pages." };
  let ranges: PageRange[];
  if (method === "points") {
    const values = text.split(",").map((part) => parsePositiveInt(part.trim()));
    if (values.length === 0 || values.some((value) => value === null)) {
      return { ranges: [], error: "Enter page numbers separated by commas, such as 3, 7." };
    }
    const points = values as number[];
    if (
      points.some(
        (point, i) => point < 1 || point >= pageCount || (i > 0 && point <= (points[i - 1] ?? 0)),
      )
    ) {
      return { ranges: [], error: "Split points must increase and fall before the last page." };
    }
    const boundaries = [0, ...points, pageCount];
    ranges = boundaries.slice(1).map((end, i) => ({ start: (boundaries[i] ?? 0) + 1, end }));
  } else {
    const parts = text.split(/[,\n]+/).map((part) => part.trim());
    if (parts.length === 0 || parts.some((part) => !/^\d+\s*-\s*\d+$/.test(part))) {
      return {
        ranges: [],
        error: "Enter ranges such as 1-3, 4-8, one per line or comma-separated.",
      };
    }
    ranges = [];
    for (const part of parts) {
      const [first, last] = part.split("-").map((value) => parsePositiveInt(value.trim()));
      if (
        first === null ||
        last === null ||
        first === undefined ||
        last === undefined ||
        first > last ||
        last > pageCount
      ) {
        return { ranges: [], error: `Every range must be within pages 1–${String(pageCount)}.` };
      }
      ranges.push({ start: first, end: last });
    }
  }
  const names = ranges.map((range) => [range.start, range.end].join("-"));
  if (new Set(names).size !== names.length) {
    return { ranges: [], error: "Identical page ranges would produce duplicate PDF names." };
  }
  if (mode === "replace") {
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    let next = 1;
    for (const range of sorted) {
      if (range.start !== next) {
        return {
          ranges: [],
          error: "Replace Original requires every page exactly once, without gaps or overlaps.",
        };
      }
      next = range.end + 1;
    }
    if (next !== pageCount + 1) {
      return { ranges: [], error: "Replace Original must cover the source PDF's final page." };
    }
  }
  return { ranges, error: null };
}
