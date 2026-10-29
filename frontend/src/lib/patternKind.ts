import type { components } from "../api/schema";

export type PatternKind = components["schemas"]["PatternKind"];

/**
 * What an uploaded PDF is, in the order the upload form offers them. One make
 * often needs several PDFs (product owner, 2026-10-29): the pattern, its
 * instructions, sometimes a projector file.
 */
export const PATTERN_KINDS: readonly { value: PatternKind; label: string }[] = [
  { value: "pattern", label: "Pattern" },
  { value: "instructions", label: "Instructions" },
  { value: "projector_file", label: "Projector file" },
  { value: "other", label: "Other" },
];

export function kindLabel(kind: PatternKind): string {
  return PATTERN_KINDS.find((k) => k.value === kind)?.label ?? "Pattern";
}
