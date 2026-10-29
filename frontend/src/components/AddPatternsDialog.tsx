import { useState } from "react";

import { errorMessage } from "../api/client";
import { useFilePattern, usePatterns, useProjectPatterns } from "../api/queries";
import { validateProjectSize } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { PatternIcon } from "./icons";
import { TextField } from "./TextField";

/** Choose patterns from her library to add to one project. */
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
  const [chosen, setChosen] = useState<Map<number, string>>(new Map());
  const [size, setSize] = useState("");
  const [sizeError, setSizeError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const already = new Set(inProject.data?.items.map((f) => f.pattern_id) ?? []);

  const save = async () => {
    const problem = validateProjectSize(size);
    setSizeError(problem);
    if (problem || chosen.size === 0) return;
    setSaving(true);
    const failed: string[] = [];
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
    onSaved(
      `Added ${String(chosen.size)} ${chosen.size === 1 ? "pattern" : "patterns"} to “${projectName}”.`,
    );
  };

  return (
    <Dialog title={`Add patterns to “${projectName}”`} onClose={onClose} busy={saving}>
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
            Loading your patterns…
          </p>
        ) : library.isError || inProject.isError ? (
          <div role="alert" className="space-y-2">
            <p>We couldn’t load your patterns. {errorMessage(library.error ?? inProject.error)}</p>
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
        ) : library.data.items.length === 0 ? (
          <p className="text-muted">{q ? "No matching patterns." : "Your library is empty."}</p>
        ) : (
          <fieldset>
            <legend className="sr-only">Patterns</legend>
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
        )}
        <TextField
          className="mt-4"
          label="Size you are cutting"
          hint="Optional. Used for every pattern you add now, such as 12 or M."
          value={size}
          error={sizeError}
          onChange={(event) => {
            setSize(event.target.value);
          }}
        />
      </div>

      {failures.length > 0 && <Alert>Some patterns weren’t added: {failures.join(", ")}.</Alert>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button disabled={saving || chosen.size === 0} onClick={() => void save()}>
          {saving
            ? "Adding…"
            : `Add ${chosen.size > 0 ? String(chosen.size) : ""} ${chosen.size === 1 ? "pattern" : "patterns"}`.replace(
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
