import { kindLabel, type PatternKind } from "../lib/patternKind";

/** A small label saying what a PDF is: Pattern, Instructions, Projector file, or her own type. */
export function KindBadge({
  kind,
  kindName = null,
  className = "",
}: {
  kind: PatternKind;
  kindName?: string | null;
  className?: string;
}) {
  return (
    <span
      className={`inline-block rounded-full border border-navy/30 bg-wash px-2 py-0.5 text-xs font-semibold text-navy ${className}`}
    >
      {kindLabel(kind, kindName)}
    </span>
  );
}
