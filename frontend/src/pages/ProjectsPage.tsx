import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { errorMessage, type OwnProject } from "../api/client";
import { useCreateOwnProject, useMyProjects, useProjectPatterns } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { FieldError, fieldClasses, TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { validateProjectFabric, validateProjectName } from "../lib/validation";

/**
 * Her projects (backlog item 7, as changed on 2026-10-28): things she is making,
 * each from one or more of her patterns. "New project" is always on screen;
 * patterns are filed under a project when she adds them.
 */
export function ProjectsPage() {
  const online = useOnlineStatus();
  const [params, setParams] = useSearchParams();
  const projects = useMyProjects();
  const [adding, setAdding] = useState(params.get("new") === "1");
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

  const closeForm = () => {
    setAdding(false);
    // A reload should not reopen a form she has finished with.
    if (params.has("new")) setParams({}, { replace: true });
  };

  return (
    <section aria-labelledby="projects-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="projects-heading" className="text-2xl font-semibold">
          My projects
        </h1>
        {online && !adding && (
          <Button
            ref={newButton}
            onClick={() => {
              setMessage("");
              setAdding(true);
            }}
          >
            New project
          </Button>
        )}
      </div>
      <p className="mt-1 text-muted">
        Something you are making, from one or more of your patterns. File a pattern under a project
        when you add it.
      </p>

      {!online && (
        <p role="status" className="mt-4 text-sm text-muted">
          Projects need a connection. Reconnect to see or start them.
        </p>
      )}

      {online && adding && (
        <div className="mt-6">
          <NewProjectForm
            onSaved={(project) => {
              closeForm();
              setMessage(`Project “${project.name}” saved.`);
              focusNext.current = "message";
            }}
            onCancel={() => {
              closeForm();
              focusNext.current = "new";
            }}
          />
        </div>
      )}

      <p ref={messageRef} role="status" tabIndex={-1} className="mt-4 font-medium empty:hidden">
        {message && (
          <>
            <span aria-hidden="true">✓ </span>
            {message}
          </>
        )}
      </p>

      {online && (
        <div className="mt-6">
          {projects.isPending ? (
            <p role="status" className="text-muted">
              Loading your projects…
            </p>
          ) : projects.isError ? (
            <div role="alert" className="space-y-3">
              <p>We couldn’t load your projects. {errorMessage(projects.error)}</p>
              <Button
                variant="secondary"
                disabled={projects.isRefetching}
                onClick={() => void projects.refetch()}
              >
                {projects.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : projects.data.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-ink/30 p-8 text-center">
              <h2 className="text-lg font-semibold">No projects yet</h2>
              <p className="mt-2 text-muted">
                Press New project to start one, then file patterns under it when you add them.
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {projects.data.items.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function ProjectCard({ project }: { project: OwnProject }) {
  const nameId = useId();
  const patterns = useProjectPatterns(project.id);
  return (
    <li aria-labelledby={nameId} className="rounded-md border border-ink/20 bg-white p-4">
      <h2 id={nameId} className="text-lg font-semibold break-words">
        {project.name}
      </h2>
      <p className="mt-1 text-sm break-words whitespace-pre-wrap">
        <span className="font-medium">Fabric:</span> {project.fabric ?? "Not recorded"}
      </p>
      <h3 className="mt-3 font-medium">Patterns</h3>
      {patterns.isPending ? (
        <p role="status" className="text-sm text-muted">
          Loading patterns…
        </p>
      ) : patterns.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>We couldn’t load this project’s patterns. {errorMessage(patterns.error)}</p>
          <Button
            variant="secondary"
            disabled={patterns.isRefetching}
            onClick={() => void patterns.refetch()}
          >
            {patterns.isRefetching ? "Trying again…" : "Try again"}
          </Button>
        </div>
      ) : patterns.data.items.length === 0 ? (
        <p className="text-sm text-muted">No patterns filed here yet.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {patterns.data.items.map((filed) => (
            <li key={filed.pattern_id}>
              <Link
                to={`/patterns/${String(filed.pattern_id)}`}
                className="text-thread underline underline-offset-4"
              >
                {filed.pattern_title}
              </Link>{" "}
              <span className="text-muted">· Size {filed.size ?? "not recorded"}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function NewProjectForm({
  onSaved,
  onCancel,
}: {
  onSaved: (project: OwnProject) => void;
  onCancel: () => void;
}) {
  const createProject = useCreateOwnProject();
  const fabricId = useId();
  const fabricErrorId = `${fabricId}-error`;
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [name, setName] = useState("");
  const [fabric, setFabric] = useState("");
  const [errors, setErrors] = useState<{ name?: string; fabric?: string }>({});

  useEffect(() => {
    formRef.current?.querySelector("input")?.focus();
  }, []);

  return (
    <form
      ref={formRef}
      noValidate
      aria-label="New project"
      className="max-w-xl space-y-3 rounded-md border border-ink/20 bg-white p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const found = { name: validateProjectName(name), fabric: validateProjectFabric(fabric) };
        setErrors(found);
        if (found.name || found.fabric) {
          focusFirstInvalid();
          return;
        }
        createProject.mutate({ name: name.trim(), fabric: fabric.trim() }, { onSuccess: onSaved });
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
      <div>
        <label htmlFor={fabricId} className="block font-semibold">
          Fabric description (optional)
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
