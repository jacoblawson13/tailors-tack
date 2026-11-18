import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Project } from "../api/client";
import { useProjects } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { AssignProjectsDialog } from "./AssignProjectsDialog";
import { Button } from "./Button";
import { Disclosure } from "./Disclosure";
import { EditSizeDialog } from "./EditSizeDialog";
import { PatternMaterialsEditor } from "./PatternMaterialsEditor";

/**
 * The projects this pattern is in (backlog item 7, as made into folders by
 * SCRUM-26), each with the independent size and material notes. "Assign to project"
 * opens a window to add it to projects, take it out, or start a new one.
 * Each project's notes show in the column to the left of the PDF.
 */
export function ProjectsPanel({ patternId, title }: { patternId: number; title: string }) {
  const online = useOnlineStatus();
  const projects = useProjects(patternId);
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
      className="mt-3 min-w-0"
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
        Each project keeps its own size and materials for this file.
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
                patternId={patternId}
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
  patternId,
  onChangeSize,
}: {
  project: Project;
  patternId: number;
  /** Left out while offline, when sizes cannot be saved. */
  onChangeSize?: (() => void) | undefined;
}) {
  const nameId = useId();
  return (
    <li aria-labelledby={nameId} className="rounded-md border border-ink/20 bg-white p-3">
      <h3 id={nameId} className="font-semibold break-words">
        {project.name}
      </h3>
      {/* Laid out like the Materials box below, so the two line up. */}
      <section
        aria-label={`Size for ${project.name}`}
        className="mt-3 rounded-xl border border-line bg-white p-3 text-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold">Size</h4>
          {onChangeSize && (
            <Button
              variant="secondary"
              aria-describedby={nameId}
              className="!min-h-9 !px-2"
              onClick={onChangeSize}
            >
              Change size
            </Button>
          )}
        </div>
        <p className={`mt-2 break-words ${project.size ? "" : "text-muted"}`}>
          {project.size ?? "Not recorded"}
        </p>
      </section>
      <PatternMaterialsEditor
        key={`${String(project.id)}:${JSON.stringify(project.materials)}:${project.material_notes}`}
        projectId={project.id}
        patternId={patternId}
        projectName={project.name}
        materials={project.materials}
        materialNotes={project.material_notes}
      />
    </li>
  );
}
