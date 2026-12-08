import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useProjects, useUpdateFiledSize } from "../api/queries";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { validateProjectSize } from "../lib/validation";
import { AssignProjectsDialog } from "./AssignProjectsDialog";
import { PatternMaterialsEditor } from "./PatternMaterialsEditor";
import { Button } from "./Button";
import { FieldError, fieldClasses } from "./TextField";

/**
 * Top of the file page, under "Pattern by …" (Sprint 4, backlog item 5): the one
 * place for this file's projects. One box holds a "Choose project" dropdown listing
 * every project the file is in, each option showing that project's size (Sprint 5:
 * replaced one tab per project, which grew too wide with many projects), with
 * "+ Add to project" beside it. Under a line, the same box holds the chosen
 * project's size (typed and saved in place) and its materials. The selected project
 * lives in the URL (`?project=`), so the notes columns follow the dropdown. Size and
 * materials belong to the (project, file) pair.
 */
export function ProjectSizeBar({ patternId, title }: { patternId: number; title: string }) {
  const online = useOnlineStatus();
  const projects = useProjects(patternId);
  const [selectedProjectId, selectProject] = useSelectedProjectId();
  const [saved, setSaved] = useState("");
  const [assigning, setAssigning] = useState(false);
  const baseId = useId();
  const statusRef = useRef<HTMLParagraphElement>(null);
  const focusStatus = useRef(false);

  // After the Assign window saves, move focus to the message that says what changed.
  useEffect(() => {
    if (!focusStatus.current) return;
    focusStatus.current = false;
    statusRef.current?.focus();
  });

  if (projects.isPending) {
    return (
      <section aria-label="Projects" className="mt-3">
        <p role="status" className="text-sm text-muted">
          Loading projects…
        </p>
      </section>
    );
  }
  if (projects.isError) {
    return (
      <section aria-label="Projects" className="mt-3">
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <p>We couldn’t load this file’s projects. {errorMessage(projects.error)}</p>
          <Button
            variant="secondary"
            className="!min-h-9 !px-2"
            disabled={projects.isRefetching}
            onClick={() => void projects.refetch()}
          >
            {projects.isRefetching ? "Trying again…" : "Try again"}
          </Button>
        </div>
      </section>
    );
  }
  const list = projects.data.items;
  const project = list.find((p) => p.id === selectedProjectId) ?? list[0] ?? null;

  const assign = online && (
    <Button
      variant="secondary"
      className="!min-h-9 !border-dashed !px-2.5 text-sm"
      onClick={() => {
        setSaved("");
        setAssigning(true);
      }}
    >
      + Add to project
    </Button>
  );
  const dialog = assigning && (
    <AssignProjectsDialog
      patternId={patternId}
      title={title}
      onClose={() => {
        setAssigning(false);
      }}
      onSaved={(text) => {
        setAssigning(false);
        focusStatus.current = true;
        setSaved(text);
      }}
    />
  );

  if (!project) {
    return (
      <section aria-label="Projects" className="mt-3 flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted">
          Add this file to a project to record the size you are cutting.
        </p>
        {assign}
        <p
          ref={statusRef}
          role="status"
          tabIndex={-1}
          className="w-full text-sm font-medium empty:hidden"
        >
          {saved}
        </p>
        {dialog}
      </section>
    );
  }

  const selectId = `${baseId}-project`;

  function choose(next: Project) {
    setSaved("");
    selectProject(next.id);
  }

  return (
    <section
      aria-label="Projects"
      className="mt-3 min-w-0 rounded-control border border-line bg-surface px-3 py-2 text-sm"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 pb-2">
        <label htmlFor={selectId} className="font-semibold">
          Choose project
        </label>
        <select
          id={selectId}
          value={project.id}
          className="min-h-9 max-w-full min-w-0 rounded-control border border-field bg-surface py-1 pr-8 pl-3 text-sm font-semibold text-ink focus:border-thread focus:ring-4 focus:ring-sky/30 sm:max-w-[22rem]"
          onChange={(event) => {
            const next = list.find((p) => p.id === Number(event.target.value));
            if (next) choose(next);
          }}
        >
          {list.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.size ?? "no size"}
            </option>
          ))}
        </select>
        {assign}
      </div>
      <div
        role="group"
        aria-label={`${project.name}, ${project.size ? `size ${project.size}` : "no size"}`}
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2"
      >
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
        <p ref={statusRef} role="status" tabIndex={-1} className="text-sm font-medium empty:hidden">
          {saved}
        </p>
        <PatternMaterialsEditor
          key={`${String(project.id)}:${JSON.stringify(project.materials)}:${project.material_notes}`}
          projectId={project.id}
          patternId={patternId}
          projectName={project.name}
          materials={project.materials}
          materialNotes={project.material_notes}
          className="mt-1 w-full border-t border-line pt-2 text-sm"
        />
      </div>
      {dialog}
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
        <span className="font-semibold">Size for {project.name}:</span>{" "}
        {project.size ?? "Not recorded"}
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
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 font-semibold break-words">
          Size for {project.name}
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
