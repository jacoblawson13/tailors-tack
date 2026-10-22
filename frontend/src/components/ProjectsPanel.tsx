import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useCreateProject, useProjects } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { validateProjectFabric, validateProjectName, validateProjectSize } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { FieldError, fieldClasses, TextField } from "./TextField";

/**
 * Each time she makes this pattern (backlog item 7): its name, the size she cut
 * and the fabric she used. Choosing a project shows its notes in the notes
 * sidebar beside the pattern's own notes.
 */
export function ProjectsPanel({ patternId }: { patternId: number }) {
  const online = useOnlineStatus();
  const headingId = useId();
  const projects = useProjects(patternId);
  const [selectedId, select] = useSelectedProjectId();
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const newButton = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<"new" | "message" | null>(null);

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target === "new") newButton.current?.focus();
    if (target === "message") messageRef.current?.focus();
  });

  return (
    <section aria-labelledby={headingId} className="mt-6 max-w-4xl">
      <h2 id={headingId} className="text-xl font-semibold">
        Projects
      </h2>
      <p className="text-sm text-muted">
        Each time you make this pattern: which size and fabric you used.
      </p>
      <p
        ref={messageRef}
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm font-medium empty:hidden"
      >
        {message}
      </p>

      <div className="mt-3">
        {projects.isPending ? (
          <p role="status" className="text-muted">
            Loading projects…
          </p>
        ) : projects.isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load this pattern’s projects. {errorMessage(projects.error)}</p>
            <Button
              variant="secondary"
              disabled={projects.isRefetching}
              onClick={() => void projects.refetch()}
            >
              {projects.isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : projects.data.items.length === 0 ? (
          <p className="text-muted">No projects yet.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {projects.data.items.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                selected={project.id === selectedId}
                onToggle={() => {
                  select(project.id === selectedId ? null : project.id);
                }}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4">
        {!online ? (
          <p className="text-sm text-muted">Projects are read-only while offline.</p>
        ) : adding ? (
          <ProjectForm
            patternId={patternId}
            onSaved={(project) => {
              setAdding(false);
              select(project.id);
              setMessage(`Project “${project.name}” saved. Its notes are in the notes sidebar.`);
              focusNext.current = "message";
            }}
            onCancel={() => {
              setAdding(false);
              focusNext.current = "new";
            }}
          />
        ) : (
          <Button
            ref={newButton}
            variant="secondary"
            onClick={() => {
              setMessage("");
              setAdding(true);
            }}
          >
            New project
          </Button>
        )}
      </div>
    </section>
  );
}

function ProjectCard({
  project,
  selected,
  onToggle,
}: {
  project: Project;
  selected: boolean;
  onToggle: () => void;
}) {
  const nameId = useId();
  return (
    <li
      aria-labelledby={nameId}
      className={`rounded-md border bg-white p-3 ${selected ? "border-2 border-thread" : "border-ink/20"}`}
    >
      <h3 id={nameId} className="font-semibold break-words">
        {project.name}
      </h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-sm">
        <dt className="font-medium">Size</dt>
        <dd className="break-words">{project.size ?? "Not recorded"}</dd>
        <dt className="font-medium">Fabric</dt>
        <dd className="break-words whitespace-pre-wrap">{project.fabric ?? "Not recorded"}</dd>
      </dl>
      {/* Pressed state shows as text and underline too, never colour alone. */}
      <Button
        variant={selected ? "primary" : "secondary"}
        aria-pressed={selected}
        aria-describedby={nameId}
        className={`mt-3 ${selected ? "underline decoration-2 underline-offset-4" : ""}`}
        onClick={onToggle}
      >
        {selected ? "Showing its notes" : "Show its notes"}
      </Button>
    </li>
  );
}

function ProjectForm({
  patternId,
  onSaved,
  onCancel,
}: {
  patternId: number;
  onSaved: (project: Project) => void;
  onCancel: () => void;
}) {
  const createProject = useCreateProject(patternId);
  const fabricId = useId();
  const fabricErrorId = `${fabricId}-error`;
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [name, setName] = useState("");
  const [size, setSize] = useState("");
  const [fabric, setFabric] = useState("");
  const [errors, setErrors] = useState<{ name?: string; size?: string; fabric?: string }>({});

  useEffect(() => {
    formRef.current?.querySelector("input")?.focus();
  }, []);

  return (
    <form
      ref={formRef}
      noValidate
      aria-label="New project"
      className="max-w-xl space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const found = {
          name: validateProjectName(name),
          size: validateProjectSize(size),
          fabric: validateProjectFabric(fabric),
        };
        setErrors(found);
        if (found.name || found.size || found.fabric) {
          focusFirstInvalid();
          return;
        }
        createProject.mutate(
          { name: name.trim(), size: size.trim(), fabric: fabric.trim() },
          { onSuccess: onSaved },
        );
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !createProject.isPending) onCancel();
      }}
    >
      <TextField
        label="Project name"
        value={name}
        error={errors.name}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <TextField
        label="Size"
        hint="Optional. As the pattern names it, such as 12 or M."
        value={size}
        error={errors.size}
        onChange={(event) => {
          setSize(event.target.value);
        }}
      />
      <div>
        <label htmlFor={fabricId} className="block font-semibold">
          Fabric description
        </label>
        <textarea
          id={fabricId}
          rows={3}
          value={fabric}
          onChange={(event) => {
            setFabric(event.target.value);
          }}
          aria-invalid={errors.fabric ? true : undefined}
          aria-describedby={errors.fabric ? fabricErrorId : undefined}
          className={`mt-1 block ${fieldClasses(errors.fabric)}`}
        />
        {errors.fabric && <FieldError id={fabricErrorId} message={errors.fabric} />}
      </div>
      {createProject.isError && (
        <Alert>The project wasn’t saved. {errorMessage(createProject.error)}</Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={createProject.isPending}>
          {createProject.isPending ? "Saving…" : "Save project"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={createProject.isPending}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
