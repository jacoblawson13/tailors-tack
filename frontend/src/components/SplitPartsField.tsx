import { useId } from "react";

import { useKindNames } from "../api/queries";
import { PATTERN_KINDS, type KindChoice } from "../lib/patternKind";
import type { Part } from "../lib/splitParts";
import { Button } from "./Button";
import { TextField, fieldClasses } from "./TextField";

/** Errors for one part, keyed by what they belong to. */
export interface PartErrors {
  pages?: string | undefined;
  kindName?: string | undefined;
}

const OTHER = "other";
const OWN = "own:";

function choiceValue(kind: KindChoice): string {
  if (kind.kind !== "other") return kind.kind;
  return kind.fromList ? `${OWN}${kind.kindName}` : OTHER;
}

function choiceFrom(value: string, typedName: string): KindChoice {
  if (value.startsWith(OWN))
    return { kind: "other", kindName: value.slice(OWN.length), fromList: true };
  if (value === OTHER) return { kind: "other", kindName: typedName, fromList: false };
  const builtIn = PATTERN_KINDS.find((k) => k.value === value);
  return { kind: builtIn?.value ?? "pattern", kindName: "", fromList: false };
}

/**
 * "Split file" on the upload form: one row per part, each a type and its pages.
 * The parts become separate files named "<title> - <type>".
 */
export function SplitPartsField({
  parts,
  errors,
  pageCount,
  titles,
  keepOriginal,
  onKeepOriginalChange,
  disabled = false,
  onChange,
  onAdd,
  onRemove,
}: {
  parts: readonly Part[];
  errors: Readonly<Record<number, PartErrors>>;
  /** Pages in the chosen file; null while it is read or when nothing is chosen. */
  pageCount: number | null;
  /** The names the parts will get, once every part is valid. */
  titles: readonly string[] | null;
  /** Keep the whole file in the library too, beside its parts. */
  keepOriginal: boolean;
  onKeepOriginalChange: (keep: boolean) => void;
  disabled?: boolean;
  onChange: (key: number, part: Part) => void;
  onAdd: () => void;
  onRemove: (key: number) => void;
}) {
  const ownNames = useKindNames().data ?? [];
  const namesId = useId();
  return (
    <fieldset className="space-y-3 rounded-xl border border-line bg-paper/40 p-3">
      <legend className="px-2 font-semibold text-navy">Parts</legend>
      {pageCount !== null && (
        <p className="text-sm text-muted">
          {pageCount === 1 ? "1 page" : `${String(pageCount)} pages`}
        </p>
      )}
      <ol className="space-y-3">
        {parts.map((part, index) => (
          <PartRow
            key={part.key}
            number={index + 1}
            part={part}
            ownNames={ownNames}
            errors={errors[part.key] ?? {}}
            disabled={disabled}
            canRemove={parts.length > 1}
            onChange={(next) => {
              onChange(part.key, next);
            }}
            onRemove={() => {
              onRemove(part.key);
            }}
          />
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button type="button" variant="secondary" disabled={disabled} onClick={onAdd}>
          Add part
        </Button>
        <label className="inline-flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="size-5"
            checked={keepOriginal}
            disabled={disabled}
            onChange={(event) => {
              onKeepOriginalChange(event.target.checked);
            }}
          />
          Keep original
        </label>
      </div>
      {titles && titles.length > 0 && (
        <div className="text-sm">
          <p id={namesId} className="font-semibold">
            Saved as
          </p>
          <ul aria-labelledby={namesId} className="mt-1 list-disc pl-5">
            {titles.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}

function PartRow({
  number,
  part,
  ownNames,
  errors,
  disabled,
  canRemove,
  onChange,
  onRemove,
}: {
  number: number;
  part: Part;
  ownNames: readonly string[];
  errors: PartErrors;
  disabled: boolean;
  canRemove: boolean;
  onChange: (part: Part) => void;
  onRemove: () => void;
}) {
  const typeId = useId();
  const typingOther = part.kind.kind === "other" && !part.kind.fromList;
  const builtIn = PATTERN_KINDS.filter((kind) => kind.value !== "other");
  return (
    <li className="rounded-lg border border-line bg-white p-3">
      <div className="grid items-start gap-3 sm:grid-cols-[1fr_8rem_auto]">
        <div>
          <label htmlFor={typeId} className="block font-semibold">
            Part {number} type
          </label>
          <select
            id={typeId}
            value={choiceValue(part.kind)}
            disabled={disabled}
            className={`mt-1 min-h-11 ${fieldClasses(undefined)}`}
            onChange={(event) => {
              onChange({ ...part, kind: choiceFrom(event.target.value, "") });
            }}
          >
            {builtIn.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
            {ownNames.map((name) => (
              <option key={name} value={`${OWN}${name}`}>
                {name}
              </option>
            ))}
            <option value={OTHER}>Other…</option>
          </select>
        </div>
        <TextField
          label={`Part ${String(number)} pages`}
          placeholder="1-3"
          inputMode="numeric"
          autoComplete="off"
          value={part.pages}
          error={errors.pages}
          disabled={disabled}
          onChange={(event) => {
            onChange({ ...part, pages: event.target.value });
          }}
        />
        {canRemove && (
          <Button
            type="button"
            variant="secondary"
            className="sm:mt-7"
            aria-label={`Remove part ${String(number)}`}
            disabled={disabled}
            onClick={onRemove}
          >
            Remove
          </Button>
        )}
      </div>
      {typingOther && (
        <TextField
          className="mt-2"
          label={`Part ${String(number)} type name (optional)`}
          placeholder="Fabric chart"
          value={part.kind.kindName}
          error={errors.kindName}
          disabled={disabled}
          onChange={(event) => {
            onChange({ ...part, kind: choiceFrom(OTHER, event.target.value) });
          }}
        />
      )}
    </li>
  );
}
