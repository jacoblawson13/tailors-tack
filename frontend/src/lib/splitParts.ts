/**
 * The upload form's "Split file": each part is a type and its pages. Parts are
 * named "<title> - <type>", the way the server names them; a type used twice
 * also names its pages. The server checks everything again.
 */
import { kindLabel, type KindChoice } from "./patternKind";

export interface Part {
  /** Stable across edits, for React keys and field ids. */
  key: number;
  kind: KindChoice;
  pages: string;
}

export interface PageRange {
  start: number;
  end: number;
}

/** "4" or "1-3" (spaces and en dashes allowed), within the file's pages. */
export function parsePages(text: string, pageCount: number): PageRange | string {
  const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(text);
  if (!match) return "Enter one page, such as 4, or a range, such as 1-3.";
  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (start < 1 || end < start) return "Start with the lower page, such as 1-3.";
  if (end > pageCount) {
    return pageCount === 1
      ? "This file has only 1 page."
      : `This file has ${String(pageCount)} pages.`;
  }
  return { start, end };
}

/** What each part will be called, matching the server. */
export function partTitles(
  title: string,
  parts: readonly { kind: KindChoice; range: PageRange }[],
) {
  const labels = parts.map(({ kind }) => kindLabel(kind.kind, kind.kindName.trim() || null));
  const folded = labels.map((label) => label.toLocaleLowerCase());
  return parts.map(({ range }, i) => {
    const label = labels[i] ?? "";
    const base = `${title} - ${label}`;
    if (folded.filter((f) => f === folded[i]).length < 2) return base;
    const pages =
      range.start === range.end
        ? String(range.start)
        : `${String(range.start)}-${String(range.end)}`;
    return `${base} (pages ${pages})`;
  });
}
