import { useState } from "react";

import { errorMessage } from "../api/client";
import { useAddFolderToProject, usePatternFolders } from "../api/patternFolders";
import { useFilePattern, usePatterns, useProjectPatterns } from "../api/queries";
import { validateProjectSize } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { PatternFolderIcon, PatternIcon } from "./icons";
import { TextField } from "./TextField";

/** Choose pattern folders and files from her library to add to one project. */
export function AddPatternsDialog({
  projectId,
  projectName,
  onClose,
  onSaved,
}: {
  projectId: number;
  projectName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [q, setQ] = useState("");
  const library = usePatterns(1, q);
  const inProject = useProjectPatterns(projectId);
  const file = useFilePattern();
  const folders = usePatternFolders(q);
  const addFolder = useAddFolderToProject();
  const [chosen, setChosen] = useState<Map<number, string>>(new Map());
  const [chosenFolders, setChosenFolders] = useState<Map<number, string>>(new Map());
  const picked = chosen.size + chosenFolders.size;
  const [size, setSize] = useState("");
  const [sizeError, setSizeError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const already = new Set(inProject.data?.items.map((f) => f.pattern_id) ?? []);
  const foldersHere = new Set(inProject.data?.items.map((f) => f.pattern_group_id) ?? []);

  const save = async () => {
    const problem = validateProjectSize(size);
    setSizeError(problem);
    if (problem || picked === 0) return;
    setSaving(true);
    const failed: string[] = [];
    for (const [folderId, name] of chosenFolders) {
      try {
        await addFolder.mutateAsync({ projectId, folderId, size });
      } catch (error) {
        failed.push(`“${name}” (${errorMessage(error)})`);
      }
    }
    for (const [patternId, title] of chosen) {
      try {
        await file.mutateAsync({ projectId, patternId, size });
      } catch (error) {
        failed.push(`“${title}” (${errorMessage(error)})`);
      }
    }
    setSaving(false);
    if (failed.length) {
      setFailures(failed);
      return;
    }
    const what = [
      chosenFolders.size > 0 &&
        `${String(chosenFolders.size)} pattern ${chosenFolders.size === 1 ? "folder" : "folders"}`,
      chosen.size > 0 && `${String(chosen.size)} ${chosen.size === 1 ? "file" : "files"}`,
    ]
      .filter(Boolean)
      .join(" and ");
    onSaved(`Added ${what} to “${projectName}”.`);
  };

  return (
    <Dialog title={`Add from library to “${projectName}”`} onClose={onClose} busy={saving}>
      <form
        role="search"
        className="mt-4 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const box = event.currentTarget.elements.namedItem("q") as HTMLInputElement;
          setQ(box.value.trim());
        }}
      >
        <TextField
          className="flex-1"
          name="q"
          label="Search your library"
          placeholder="Title, designer or tag"
          maxLength={200}
        />
        <Button variant="secondary">Search</Button>
      </form>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
        {library.isPending || inProject.isPending ? (
          <p role="status" className="text-muted">
            Loading your library…
          </p>
        ) : library.isError || inProject.isError ? (
          <div role="alert" className="space-y-2">
            <p>We couldn’t load your library. {errorMessage(library.error ?? inProject.error)}</p>
            <Button
              variant="secondary"
              onClick={() => {
                void library.refetch();
                void inProject.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : library.data.items.length === 0 && (folders.data?.total ?? 0) === 0 ? (
          <p className="text-muted">{q ? "No matching files." : "Your library is empty."}</p>
        ) : (
          <>
            {(folders.data?.items.length ?? 0) > 0 && (
              <fieldset className="mb-4">
                <legend className="font-semibold">Pattern folders</legend>
                <p className="text-sm text-muted">Adds every file in the folder.</p>
                <ul className="mt-1 space-y-1">
                  {folders.data?.items.map((folder) => (
                    <li key={folder.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                        <input
                          type="checkbox"
                          className="size-5 accent-thread"
                          checked={chosenFolders.has(folder.id)}
                          onChange={() => {
                            const next = new Map(chosenFolders);
                            if (next.has(folder.id)) next.delete(folder.id);
                            else next.set(folder.id, folder.name);
                            setChosenFolders(next);
                          }}
                        />
                        <PatternFolderIcon className="size-6 shrink-0" />
                        <span className="break-words">
                          {folder.name}
                          <span className="text-sm text-muted">
                            {" "}
                            · {folder.file_count} {folder.file_count === 1 ? "file" : "files"}
                            {foldersHere.has(folder.id) && " · in this project"}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            <fieldset>
              <legend
                className={(folders.data?.items.length ?? 0) > 0 ? "font-semibold" : "sr-only"}
              >
                Files
              </legend>
              <ul className="space-y-1">
                {library.data.items.map((pattern) => {
                  const here = already.has(pattern.id);
                  return (
                    <li key={pattern.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                        <input
                          type="checkbox"
                          className="size-5 accent-thread"
                          disabled={here}
                          checked={here || chosen.has(pattern.id)}
                          onChange={() => {
                            const next = new Map(chosen);
                            if (next.has(pattern.id)) next.delete(pattern.id);
                            else next.set(pattern.id, pattern.title);
                            setChosen(next);
                          }}
                        />
                        <PatternIcon className="size-6 shrink-0" />
                        <span className="break-words">
                          {pattern.title}
                          {pattern.group_name && (
                            <span className="text-sm text-muted"> · in {pattern.group_name}</span>
                          )}
                          {here && <span className="text-sm text-muted"> · already here</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {library.data.total > library.data.items.length && (
                <p className="mt-2 text-sm text-muted">
                  Showing your newest {library.data.items.length}. Search to find others.
                </p>
              )}
            </fieldset>
          </>
        )}
        <TextField
          className="mt-4"
          label="Size you are cutting"
          hint="Optional. Used for every file you add now, such as 12 or M."
          value={size}
          error={sizeError}
          onChange={(event) => {
            setSize(event.target.value);
          }}
        />
      </div>

      {failures.length > 0 && <Alert>Some weren’t added: {failures.join(", ")}.</Alert>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button disabled={saving || picked === 0} onClick={() => void save()}>
          {saving
            ? "Adding…"
            : chosenFolders.size > 0
              ? "Add"
              : `Add ${chosen.size > 0 ? String(chosen.size) : ""} ${chosen.size === 1 ? "file" : "files"}`.replace(
                  "  ",
                  " ",
                )}
        </Button>
        <Button variant="secondary" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
