import { useId } from "react";

import { errorMessage } from "../api/client";
import { usePatternFolders } from "../api/patternFolders";
import { Button } from "./Button";
import { FieldError, fieldClasses } from "./TextField";

/** Where an upload goes: a new pattern folder, one she has, or on its own. */
export type FolderChoice =
  { mode: "new"; name: string } | { mode: "existing"; id: number | null } | { mode: "none" };

/**
 * "Pattern Folder" on the upload form (Sprint 5). A pattern such as "Fall Dress"
 * often comes as several files; this puts each upload in its folder.
 */
export function PatternFolderField({
  value,
  onChange,
  error,
  disabled = false,
  allowNone = true,
  legend = "Pattern Folder",
}: {
  value: FolderChoice;
  onChange: (choice: FolderChoice) => void;
  /** A problem with the new folder's name, or with the folder picked. */
  error?: string | undefined;
  disabled?: boolean;
  /** Offer "Just this file (no folder)". */
  allowNone?: boolean;
  legend?: string;
}) {
  const folders = usePatternFolders();
  const id = useId();
  const nameId = `${id}-name`;
  const pickId = `${id}-pick`;
  const errorId = `${id}-error`;
  const hasFolders = (folders.data?.items.length ?? 0) > 0;

  const radio = (mode: FolderChoice["mode"], label: string, next: FolderChoice) => (
    <label className="inline-flex min-h-11 items-center gap-2">
      <input
        type="radio"
        name={`${id}-mode`}
        className="size-5"
        checked={value.mode === mode}
        disabled={disabled}
        onChange={() => {
          onChange(next);
        }}
      />
      {label}
    </label>
  );

  return (
    <fieldset className="rounded-md border border-ink/20 p-4">
      <legend className="px-1 font-semibold">{legend}</legend>
      <p className="text-sm text-muted">
        Keep a pattern’s files together, such as its pattern, instructions and projector file.
      </p>
      <div className="mt-2 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {radio("new", "New pattern folder", { mode: "new", name: "" })}
          {value.mode === "new" && (
            <>
              <label htmlFor={nameId} className="sr-only">
                New pattern folder name
              </label>
              <input
                id={nameId}
                name="folderName"
                value={value.name}
                maxLength={200}
                placeholder="Name, such as Fall Dress"
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                className={`min-h-11 max-w-xs ${fieldClasses(error)}`}
                onChange={(event) => {
                  onChange({ mode: "new", name: event.target.value });
                }}
              />
            </>
          )}
        </div>
        {(hasFolders || value.mode === "existing") && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {radio("existing", "Add to a pattern folder you have", {
              mode: "existing",
              id: folders.data?.items[0]?.id ?? null,
            })}
            {value.mode === "existing" && (
              <>
                <label htmlFor={pickId} className="sr-only">
                  Pattern folder
                </label>
                <select
                  id={pickId}
                  name="folder"
                  value={value.id ?? ""}
                  disabled={disabled || folders.isPending}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  className={`min-h-11 max-w-xs ${fieldClasses(error)}`}
                  onChange={(event) => {
                    onChange({ mode: "existing", id: Number(event.target.value) || null });
                  }}
                >
                  {folders.isPending && <option value="">Loading your folders…</option>}
                  {folders.data?.items.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}
        {allowNone && radio("none", "Just this file (no folder)", { mode: "none" })}
      </div>
      {error && <FieldError id={errorId} message={error} />}
      {folders.isError && (
        <p role="alert" className="mt-2 text-sm">
          We couldn’t load your pattern folders. {errorMessage(folders.error)}{" "}
          <Button
            type="button"
            variant="secondary"
            disabled={folders.isRefetching}
            onClick={() => void folders.refetch()}
          >
            {folders.isRefetching ? "Trying again…" : "Try again"}
          </Button>
        </p>
      )}
    </fieldset>
  );
}

/** The folder's name for the title "Fall Dress - Pattern", or null when there is none. */
export function folderNameOf(
  choice: FolderChoice,
  folders: readonly { id: number; name: string }[] | undefined,
): string | null {
  if (choice.mode === "new") return choice.name.trim() || null;
  if (choice.mode === "existing") return folders?.find((f) => f.id === choice.id)?.name ?? null;
  return null;
}
