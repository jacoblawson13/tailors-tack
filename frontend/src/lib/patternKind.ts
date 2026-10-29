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

/** At most this many characters in a type she names herself (matches the API). */
export const MAX_KIND_NAME_LENGTH = 50;

/** The label for a PDF: her own type name when she named an "Other" one. */
export function kindLabel(kind: PatternKind, kindName?: string | null): string {
  if (kind === "other" && kindName) return kindName;
  return PATTERN_KINDS.find((k) => k.value === kind)?.label ?? "Pattern";
}

/**
 * What the "What is this?" field holds. `fromList` says whether an "Other" name
 * was picked from her own types (its own radio) or typed in the "Other" box.
 */
export interface KindChoice {
  kind: PatternKind;
  kindName: string;
  fromList: boolean;
}

export const NEW_PATTERN_KIND: KindChoice = { kind: "pattern", kindName: "", fromList: false };

/** The choice that shows a saved PDF as it is now. */
export function kindChoiceOf(pattern: { kind: PatternKind; kind_name: string | null }): KindChoice {
  return pattern.kind === "other" && pattern.kind_name
    ? { kind: "other", kindName: pattern.kind_name, fromList: true }
    : { kind: pattern.kind, kindName: "", fromList: false };
}
