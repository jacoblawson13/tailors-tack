import { PATTERN_KINDS, type PatternKind } from "../lib/patternKind";

/** "What is this?": pattern, instructions, projector file or other, as radio buttons. */
export function KindField({
  value,
  onChange,
  disabled = false,
}: {
  value: PatternKind;
  onChange: (kind: PatternKind) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="rounded-md border border-ink/20 p-4">
      <legend className="px-1 font-semibold">What is this?</legend>
      <div className="flex flex-wrap gap-x-5">
        {PATTERN_KINDS.map((kind) => (
          <label key={kind.value} className="inline-flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name="kind"
              className="size-5"
              value={kind.value}
              checked={value === kind.value}
              disabled={disabled}
              onChange={() => {
                onChange(kind.value);
              }}
            />
            {kind.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
