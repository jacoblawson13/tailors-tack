import { useId, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useProjects, useUpdateFiledSize } from "../api/queries";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { validateProjectSize } from "../lib/validation";
import { Button } from "./Button";
import { FieldError, fieldClasses } from "./TextField";

/**
 * Part of the pinned reader toolbar (Sprint 4, backlog item 5), so it stays on
 * screen while she scrolls: which project she is reading for, and the size she
 * is cutting in it, typed and saved in place. A file in several projects gets a
 * dropdown; switching it shows that project's own size. The selected project
 * lives in the URL (`?project=`), so the notes columns follow this picker.
 * The size belongs to the (project, file) pair, as before.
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
      <p className="py-0.5 text-xs text-muted sm:text-sm">
        Add this file to a project to record the size you are cutting.
      </p>
    );
  }
  const project = list.find((p) => p.id === selectedProjectId) ?? list[0];
  if (!project) return null;

  return (
    <section
      aria-label="Project and size"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-0.5 text-sm"
    >
      {list.length > 1 ? (
        <div className="flex min-w-0 items-center gap-1.5">
          <label htmlFor={pickerId} className="shrink-0 font-semibold">
            Project
          </label>
          <select
            id={pickerId}
            value={project.id}
            onChange={(event) => {
              setSaved("");
              selectProject(Number(event.target.value));
            }}
            className={`!min-h-9 !w-auto max-w-[14rem] !py-1 !text-sm ${fieldClasses(undefined)}`}
          >
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="min-w-0 break-words">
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
      <p role="status" className="text-xs font-medium empty:hidden sm:text-sm">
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
      <p className="min-w-0">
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
      className="min-w-0"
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
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="shrink-0 font-semibold">
          Size
        </label>
        <input
          id={id}
          value={value}
          placeholder="Not recorded"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`!min-h-9 w-36 !py-1 !text-sm sm:w-44 ${fieldClasses(error)}`}
          onChange={(event) => {
            setValue(event.target.value);
            onEdit();
          }}
        />
        <Button
          type="submit"
          className="shrink-0 !min-h-9 !px-2 text-sm"
          disabled={update.isPending || unchanged}
          aria-label="Save size"
        >
          {update.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
      <p id={hintId} className="sr-only">
        The size you are cutting in this project, for example 12 graded to 14 at the hip.
      </p>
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
