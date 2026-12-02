import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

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
 * place for this file's projects. One tab per project the file is in, each showing
 * that project's size, so every size is visible at once. The selected tab holds its
 * size (typed and saved in place) and, below it, its materials. "+ Add to project"
 * opens the Assign to project window. The selected project lives in the URL
 * (`?project=`), so the notes columns follow the tabs. Size and materials belong
 * to the (project, file) pair.
 */
export function ProjectSizeBar({ patternId, title }: { patternId: number; title: string }) {
  const online = useOnlineStatus();
  const projects = useProjects(patternId);
  const [selectedProjectId, selectProject] = useSelectedProjectId();
  const [saved, setSaved] = useState("");
  const [assigning, setAssigning] = useState(false);
  const baseId = useId();
  const tabRefs = useRef(new Map<number, HTMLButtonElement>());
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
      className="!min-h-9 !rounded-b-none !border-dashed !px-2.5 text-sm"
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

  const tabId = (id: number) => `${baseId}-tab-${String(id)}`;
  const panelId = `${baseId}-panel`;

  function choose(next: Project) {
    setSaved("");
    selectProject(next.id);
  }

  // Arrow keys, Home and End move between tabs, as in any tab list.
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = list.length - 1;
    const to =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (to === null) return;
    event.preventDefault();
    const next = list[to];
    if (!next) return;
    choose(next);
    tabRefs.current.get(next.id)?.focus();
  }

  return (
    <section aria-label="Projects" className="mt-3 min-w-0">
      <div className="flex min-w-0 flex-wrap items-end gap-1 border-b-2 border-thread">
        <div role="tablist" aria-label="Projects" className="flex min-w-0 flex-wrap gap-1">
          {list.map((p, index) => {
            const selected = p.id === project.id;
            return (
              <button
                key={p.id}
                ref={(element) => {
                  if (element) tabRefs.current.set(p.id, element);
                  else tabRefs.current.delete(p.id);
                }}
                type="button"
                role="tab"
                id={tabId(p.id)}
                aria-selected={selected}
                // Read as "Linen dress, size 12" rather than with the visual separator.
                aria-label={`${p.name}, ${p.size ? `size ${p.size}` : "no size"}`}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                className={`min-h-9 max-w-[16rem] truncate rounded-t-control border px-3 py-1 text-sm focus-visible:ring-4 focus-visible:ring-sky/40 focus-visible:outline-none ${
                  selected
                    ? "border-thread bg-thread font-semibold text-white"
                    : "border-line border-b-transparent bg-wash text-ink hover:bg-surface"
                }`}
                onClick={() => {
                  choose(p);
                }}
                onKeyDown={(event) => {
                  onKeyDown(event, index);
                }}
              >
                {p.name}
                <span className={selected ? "font-normal" : "text-muted"}>
                  {" · "}
                  {p.size ?? "no size"}
                </span>
              </button>
            );
          })}
        </div>
        {assign}
      </div>
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={tabId(project.id)}
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-b-control border border-t-0 border-line bg-surface px-3 py-2 text-sm"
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
