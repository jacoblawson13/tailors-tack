import { useState } from "react";

import { errorMessage } from "../api/client";
import { useFilePattern, useMyProjects, useProjects, useUnfilePattern } from "../api/queries";
import { addableProjects, folderPath } from "../lib/projectTree";
import { validateProjectSize } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FolderIcon } from "./icons";
import { NewProjectForm } from "./NewProjectForm";
import { TextField } from "./TextField";

/**
 * Choose every project a pattern is in, like adding a file to folders in Google
 * Drive: tick or untick projects, or start a new one here, then Save.
 * Unticking takes the pattern out of that project only; it stays in her library.
 */
export function AssignProjectsDialog({
  patternId,
  title,
  onClose,
  onSaved,
}: {
  patternId: number;
  title: string;
  onClose: () => void;
  /** Called with a sentence saying what changed. */
  onSaved: (message: string) => void;
}) {
  const all = useMyProjects();
  const current = useProjects(patternId);
  const file = useFilePattern();
  const unfile = useUnfilePattern();
  const [chosen, setChosen] = useState<Set<number> | null>(null);
  const [size, setSize] = useState("");
  const [sizeError, setSizeError] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);

  const filedIds = new Set(current.data?.items.map((p) => p.id) ?? []);
  const ticked = chosen ?? filedIds;
  const everyProject = all.data?.items ?? [];
  // Only top-level projects, plus any folder it is already in so it can be taken out.
  const projects = addableProjects(everyProject, filedIds);

  const toggle = (id: number) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };

  const save = async () => {
    const problem = validateProjectSize(size);
    setSizeError(problem);
    if (problem) return;
    const name = (id: number) => projects.find((p) => p.id === id)?.name ?? "a project";
    const toAdd = [...ticked].filter((id) => !filedIds.has(id));
    const toRemove = [...filedIds].filter((id) => !ticked.has(id));
    setSaving(true);
    const failed: string[] = [];
    for (const projectId of toAdd) {
      try {
        await file.mutateAsync({ projectId, patternId, size });
      } catch (error) {
        failed.push(`“${name(projectId)}” (${errorMessage(error)})`);
      }
    }
    for (const projectId of toRemove) {
      try {
        await unfile.mutateAsync({ projectId, patternId });
      } catch (error) {
        failed.push(`“${name(projectId)}” (${errorMessage(error)})`);
      }
    }
    setSaving(false);
    if (failed.length) {
      setFailures(failed);
      return;
    }
    const parts = [
      toAdd.length ? `added to ${toAdd.map((id) => `“${name(id)}”`).join(", ")}` : "",
      toRemove.length ? `taken out of ${toRemove.map((id) => `“${name(id)}”`).join(", ")}` : "",
    ].filter(Boolean);
    onSaved(parts.length ? `“${title}” ${parts.join(" and ")}.` : "No changes to projects.");
  };

  return (
    <Dialog title={`Assign “${title}” to projects`} onClose={onClose} busy={saving}>
      <p className="mt-1 text-sm text-muted">
        Tick every project this pattern belongs in. Unticking one takes it out of that project only;
        it stays in your library.
      </p>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
        {all.isPending || current.isPending ? (
          <p role="status" className="text-muted">
            Loading your projects…
          </p>
        ) : all.isError || current.isError ? (
          <div role="alert" className="space-y-2">
            <p>We couldn’t load your projects. {errorMessage(all.error ?? current.error)}</p>
            <Button
              variant="secondary"
              onClick={() => {
                void all.refetch();
                void current.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : projects.length === 0 ? (
          <p className="text-muted">No projects yet. Start one below.</p>
        ) : (
          <fieldset>
            <legend className="sr-only">Projects</legend>
            <ul className="space-y-1">
              {projects.map((project) => {
                const path = folderPath(everyProject, project);
                return (
                  <li key={project.id}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                      <input
                        type="checkbox"
                        className="size-5 accent-thread"
                        checked={ticked.has(project.id)}
                        onChange={() => {
                          toggle(project.id);
                        }}
                      />
                      <FolderIcon className="size-6 shrink-0" />
                      <span className="break-words">
                        {project.name}
                        {path && (
                          <>
                            {" "}
                            <span className="text-sm text-muted">(in {path})</span>
                          </>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}

        <div className="mt-4">
          {adding ? (
            <NewProjectForm
              onSaved={(project) => {
                setAdding(false);
                setChosen(new Set([...ticked, project.id]));
              }}
              onCancel={() => {
                setAdding(false);
              }}
            />
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                setAdding(true);
              }}
            >
              New project
            </Button>
          )}
        </div>

        <TextField
          className="mt-4"
          label="Size you are cutting"
          hint="Optional. Used for the projects you add it to now, such as 12 or M."
          value={size}
          error={sizeError}
          onChange={(event) => {
            setSize(event.target.value);
          }}
        />
      </div>

      {failures.length > 0 && <Alert>Some projects weren’t changed: {failures.join(", ")}.</Alert>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button disabled={saving || all.isPending || current.isPending} onClick={() => void save()}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button variant="secondary" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
