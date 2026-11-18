import { useId, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useProjects, useUpdateFiledSize } from "../api/queries";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { validateProjectSize } from "../lib/validation";
import { Button } from "./Button";
import { FieldError, fieldClasses } from "./TextField";

/**
 * Top of the PDF reader (Sprint 4, backlog item 5): which project she is reading
 * for, and the size she is cutting in it, edited in place without a dialog.
 * The selected project lives in the URL (`?project=`), so the notes columns
 * follow this picker. The size belongs to the (project, file) pair, as before.
 */
export function ProjectSizeBar({ patternId }: { patternId: number }) {
  const projects = useProjects(patternId);
  const [selectedProjectId, selectProject] = useSelectedProjectId();
  const [saved, setSaved] = useState("");
  const pickerId = useId();

  // Loading and load errors are already explained in the Projects section and
  // beside the PDF; repeating them here would only add noise.
  if (!projects.isSuccess) return null;
  const list = projects.data.items;
  if (list.length === 0) {
    return (
      <p className="mt-3 text-sm text-muted">
        Add this file to a project to record the size you are cutting.
      </p>
    );
  }
  const project = list.find((p) => p.id === selectedProjectId) ?? list[0];
  if (!project) return null;

  return (
    <section
      aria-label="Project and size"
      className="mt-3 max-w-md rounded-card border border-line bg-surface p-3"
    >
      {list.length > 1 ? (
        <div>
          <label htmlFor={pickerId} className="block text-sm font-semibold">
            Project
          </label>
          <select
            id={pickerId}
            value={project.id}
            onChange={(event) => {
              setSaved("");
              selectProject(Number(event.target.value));
            }}
            className={`mt-1 min-h-11 ${fieldClasses(undefined)}`}
          >
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="text-sm">
          <span className="font-semibold">Project:</span> {project.name}
        </p>
      )}
      <SizeField
        // A new project, or a size saved elsewhere, starts the box afresh.
        key={`${String(project.id)}:${project.size ?? ""}`}
        patternId={patternId}
        project={project}
        onSaved={setSaved}
        onEdit={() => {
          setSaved("");
        }}
      />
      <p role="status" className="mt-2 text-sm font-medium empty:hidden">
        {saved}
      </p>
    </section>
  );
}

function SizeField({
  patternId,
  project,
  onSaved,
  onEdit,
}: {
  patternId: number;
  project: Project;
  onSaved: (message: string) => void;
  onEdit: () => void;
}) {
  const online = useOnlineStatus();
  const update = useUpdateFiledSize();
  const [value, setValue] = useState(project.size ?? "");
  const [error, setError] = useState<string | undefined>();
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const saveErrorId = `${id}-save-error`;
  const unchanged = value.trim() === (project.size ?? "");

  if (!online) {
    return (
      <p className="mt-2 text-sm">
        <span className="font-semibold">Size:</span> {project.size ?? "Not recorded"}
        <span className="text-muted"> (connect to the internet to change it)</span>
      </p>
    );
  }

  const describedBy = [hintId, error ? errorId : null, update.isError ? saveErrorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <form
      noValidate
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        const found = validateProjectSize(value);
        setError(found);
        if (found || unchanged) return;
        const trimmed = value.trim();
        update.mutate(
          { projectId: project.id, patternId, size: trimmed },
          {
            onSuccess: () => {
              onSaved(
                trimmed
                  ? `Saved size ${trimmed} for “${project.name}”.`
                  : `Cleared the size for “${project.name}”.`,
              );
            },
          },
        );
      }}
    >
      <label htmlFor={id} className="block text-sm font-semibold">
        Size
      </label>
      <p id={hintId} className="text-xs text-muted">
        The size you are cutting, for example 12 graded to 14 at the hip.
      </p>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          value={value}
          placeholder="Not recorded"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`min-h-11 min-w-0 flex-1 ${fieldClasses(error)}`}
          onChange={(event) => {
            setValue(event.target.value);
            onEdit();
          }}
        />
        <Button
          type="submit"
          className="shrink-0"
          disabled={update.isPending || unchanged}
          aria-label="Save size"
        >
          {update.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
      {error && <FieldError id={errorId} message={error} />}
      {update.isError && (
        <p id={saveErrorId} role="alert" className="mt-1 text-sm font-medium text-danger">
          <span className="sr-only">Error: </span>
          The size wasn’t saved. {errorMessage(update.error)}
        </p>
      )}
    </form>
  );
}
