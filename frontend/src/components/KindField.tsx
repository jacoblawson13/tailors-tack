import { errorMessage } from "../api/client";
import { useKindNames } from "../api/queries";
import { PATTERN_KINDS, type KindChoice } from "../lib/patternKind";
import { Button } from "./Button";
import { TextField } from "./TextField";

/**
 * "What is this?": pattern, instructions, projector file, the types she named
 * herself, or other. Choosing "Other" opens a box to name a new type, which is
 * offered here next time, like her own Designer Tags.
 */
export function KindField({
  value,
  onChange,
  error,
  disabled = false,
}: {
  value: KindChoice;
  onChange: (choice: KindChoice) => void;
  /** A problem with the typed name, shown under its box. */
  error?: string | undefined;
  disabled?: boolean;
}) {
  const saved = useKindNames();
  const names = saved.data ?? [];
  // The PDF being edited keeps its own type on screen even before the list loads.
  const ownNames =
    value.fromList && !names.includes(value.kindName) ? [...names, value.kindName] : names;
  const builtIn = PATTERN_KINDS.filter((kind) => kind.value !== "other");

  const radio = (key: string, label: string, checked: boolean, choice: KindChoice) => (
    <label key={key} className="inline-flex min-h-11 items-center gap-2">
      <input
        type="radio"
        name="kind"
        className="size-5"
        value={key}
        checked={checked}
        disabled={disabled}
        onChange={() => {
          onChange(choice);
        }}
      />
      {label}
    </label>
  );

  const typingOther = value.kind === "other" && !value.fromList;

  return (
    <fieldset className="rounded-md border border-ink/20 p-4">
      <legend className="px-1 font-semibold">What is this?</legend>
      <div className="flex flex-wrap gap-x-5">
        {builtIn.map((kind) =>
          radio(kind.value, kind.label, value.kind === kind.value, {
            kind: kind.value,
            kindName: "",
            fromList: false,
          }),
        )}
        {ownNames.map((name) =>
          radio(
            `own:${name}`,
            name,
            value.kind === "other" && value.fromList && value.kindName === name,
            { kind: "other", kindName: name, fromList: true },
          ),
        )}
        {radio("other", "Other", typingOther, {
          kind: "other",
          kindName: typingOther ? value.kindName : "",
          fromList: false,
        })}
      </div>
      {typingOther && (
        <TextField
          className="mt-2"
          label="Name this type"
          hint="Optional, such as Fabric chart. It is offered here next time."
          value={value.kindName}
          error={error}
          disabled={disabled}
          onChange={(event) => {
            onChange({ kind: "other", kindName: event.target.value, fromList: false });
          }}
        />
      )}
      {saved.isError && (
        <p role="alert" className="mt-2 text-sm">
          We couldn’t load the types you named before. {errorMessage(saved.error)}{" "}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void saved.refetch();
            }}
          >
            Try again
          </Button>
        </p>
      )}
    </fieldset>
  );
}
