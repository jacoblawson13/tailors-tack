import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useProjects } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { AssignProjectsDialog } from "./AssignProjectsDialog";
import { Button } from "./Button";
import { Disclosure } from "./Disclosure";
import { EditSizeDialog } from "./EditSizeDialog";

/**
 * The projects this pattern is in (backlog item 7, as made into folders by
 * SCRUM-26), each with the size she cut and the fabric. "Assign to project"
 * opens a window to add it to projects, take it out, or start a new one.
 * Choosing a project shows its notes in the notes sidebar beside the pattern's
 * own notes.
 */
export function ProjectsPanel({ patternId, title }: { patternId: number; title: string }) {
  const online = useOnlineStatus();
  const projects = useProjects(patternId);
  const [selectedId, select] = useSelectedProjectId();
  const [assigning, setAssigning] = useState(false);
  const [sizing, setSizing] = useState<Project | null>(null);
  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);
  const focusMessage = useRef(false);

  useEffect(() => {
    if (!focusMessage.current) return;
    focusMessage.current = false;
    messageRef.current?.focus();
  });

  return (
    <Disclosure
      title="Projects"
      storageKey="tailors-tack:pattern-projects-open"
      className="mt-4 max-w-4xl"
      summary={
        projects.isPending
          ? "Loading…"
          : projects.isError
            ? "Couldn’t load projects"
            : projects.data.items.length === 0
              ? "Not in any project yet"
              : projects.data.items.map((p) => p.name).join(", ")
      }
    >
      <p className="mt-2 text-sm text-muted">
        The projects this pattern is in, with the size and fabric for each.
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
          <p className="text-muted">Not in any project yet.</p>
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
                onChangeSize={
                  online
                    ? () => {
                        setMessage("");
                        setSizing(project);
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4">
        {!online ? (
          <p className="text-sm text-muted">Projects are read-only while offline.</p>
        ) : (
          <Button
            variant="secondary"
            onClick={() => {
              setMessage("");
              setAssigning(true);
            }}
          >
            Assign to project
          </Button>
        )}
      </div>
      {sizing && (
        <EditSizeDialog
          projectId={sizing.id}
          projectName={sizing.name}
          patternId={patternId}
          patternTitle={title}
          size={sizing.size}
          onClose={() => {
            setSizing(null);
          }}
          onSaved={(text) => {
            setSizing(null);
            setMessage(text);
            focusMessage.current = true;
          }}
        />
      )}
      {assigning && (
        <AssignProjectsDialog
          patternId={patternId}
          title={title}
          onClose={() => {
            setAssigning(false);
          }}
          onSaved={(text) => {
            setAssigning(false);
            setMessage(text);
            focusMessage.current = true;
          }}
        />
      )}
    </Disclosure>
  );
}

function ProjectCard({
  project,
  selected,
  onToggle,
  onChangeSize,
}: {
  project: Project;
  selected: boolean;
  onToggle: () => void;
  /** Left out while offline, when sizes cannot be saved. */
  onChangeSize?: (() => void) | undefined;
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
      <div className="mt-3 flex flex-wrap gap-2">
        {/* Pressed state shows as text and underline too, never colour alone. */}
        <Button
          variant={selected ? "primary" : "secondary"}
          aria-pressed={selected}
          aria-describedby={nameId}
          className={selected ? "underline decoration-2 underline-offset-4" : ""}
          onClick={onToggle}
        >
          {selected ? "Showing its notes" : "Show its notes"}
        </Button>
        {onChangeSize && (
          <Button variant="secondary" aria-describedby={nameId} onClick={onChangeSize}>
            Change size
          </Button>
        )}
      </div>
    </li>
  );
}
