import { useState } from "react";

import { ApiError, errorMessage, type OwnProject } from "../api/client";
import { useFilePattern, useMyProjects } from "../api/queries";
import { folderPath, projectTree } from "../lib/projectTree";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FolderIcon } from "./icons";
import { NewProjectForm } from "./NewProjectForm";

export interface ChosenFile {
  id: number;
  title: string;
}

const plural = (n: number) => `${String(n)} ${n === 1 ? "file" : "files"}`;

/**
 * Put several chosen files into projects at once: tick existing projects, or
 * (with `startNew`) name a new project made of just these files. A file already
 * in a project is left there as it is.
 */
export function BulkProjectsDialog({
  files,
  startNew = false,
  onClose,
  onSaved,
}: {
  files: readonly ChosenFile[];
  startNew?: boolean;
  onClose: () => void;
  /** Called with a sentence saying what happened. */
  onSaved: (message: string) => void;
}) {
  const all = useMyProjects();
  const file = useFilePattern();
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(startNew);
  const [saving, setSaving] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const projects = all.data?.items ?? [];

  /** File every chosen file under each project; returns what went wrong. */
  async function fileAll(targets: readonly { id: number; name: string }[]): Promise<string[]> {
    const failed: string[] = [];
    for (const project of targets) {
      for (const chosen of files) {
        try {
          await file.mutateAsync({ projectId: project.id, patternId: chosen.id });
        } catch (error) {
          // Already there is what she asked for.
          if (error instanceof ApiError && error.code === "pattern_already_in_project") continue;
          failed.push(`“${chosen.title}” in “${project.name}” (${errorMessage(error)})`);
        }
      }
    }
    return failed;
  }

  async function finish(targets: readonly { id: number; name: string }[]) {
    setSaving(true);
    const failed = await fileAll(targets);
    setSaving(false);
    if (failed.length) {
      setFailures(failed);
      return;
    }
    const names = targets.map((p) => `“${p.name}”`).join(", ");
    onSaved(`Added ${plural(files.length)} to ${names}.`);
  }

  const toggle = (id: number) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTicked(next);
  };

  const title = startNew
    ? `New project with ${plural(files.length)}`
    : `Add ${plural(files.length)} to projects`;

  return (
    <Dialog title={title} onClose={onClose} busy={saving}>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
        {startNew ? null : all.isPending ? (
          <p role="status" className="text-muted">
            Loading your projects…
          </p>
        ) : all.isError ? (
          <div role="alert" className="space-y-2">
            <p>We couldn’t load your projects. {errorMessage(all.error)}</p>
            <Button variant="secondary" onClick={() => void all.refetch()}>
              Try again
            </Button>
          </div>
        ) : projects.length === 0 ? (
          <p className="text-muted">No projects yet. Start one below.</p>
        ) : (
          <fieldset>
            <legend className="sr-only">Projects</legend>
            <ul className="space-y-1">
              {projectTree(projects).map(({ project, depth }) => {
                const path = folderPath(projects, project);
                return (
                  <li key={project.id} style={{ paddingLeft: `${String(depth * 1.5)}rem` }}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                      <input
                        type="checkbox"
                        className="size-5 accent-thread"
                        checked={ticked.has(project.id)}
                        disabled={saving}
                        onChange={() => {
                          toggle(project.id);
                        }}
                      />
                      <FolderIcon className="size-6 shrink-0" />
                      <span className="break-words">
                        {project.name}
                        {path && <span className="sr-only"> (in {path})</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}

        <div className={startNew ? "" : "mt-4"}>
          {adding ? (
            <NewProjectForm
              onSaved={(project: OwnProject) => {
                if (startNew) {
                  void finish([project]);
                  return;
                }
                setAdding(false);
                setTicked(new Set([...ticked, project.id]));
              }}
              onCancel={() => {
                if (startNew) onClose();
                else setAdding(false);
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
      </div>

      {saving && (
        <p role="status" className="mt-3 text-muted">
          Adding {plural(files.length)}…
        </p>
      )}
      {failures.length > 0 && <Alert>Some files weren’t added: {failures.join(", ")}.</Alert>}
      {!startNew && (
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            disabled={saving || ticked.size === 0}
            onClick={() =>
              void finish(
                projects.filter((p) => ticked.has(p.id)).map((p) => ({ id: p.id, name: p.name })),
              )
            }
          >
            {saving ? "Adding…" : "Add"}
          </Button>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
        </div>
      )}
    </Dialog>
  );
}
