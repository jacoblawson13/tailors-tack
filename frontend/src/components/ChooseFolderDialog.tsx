import { useState } from "react";

import { errorMessage } from "../api/client";
import { useMyProjects } from "../api/queries";
import { addableProjects, folderPath, projectTree } from "../lib/projectTree";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FolderIcon } from "./icons";

/**
 * Pick one folder to move something into: the keyboard and touch way to do what
 * dragging onto a folder does. `allowTop` offers the top of Projects (for folders);
 * `exclude` leaves out folders it cannot go into. `topLevelOnly` (for files)
 * lists only top-level projects, since files are never put in a folder inside one.
 */
export function ChooseFolderDialog({
  title,
  allowTop,
  exclude,
  topLevelOnly = false,
  onChoose,
  onClose,
}: {
  title: string;
  allowTop: boolean;
  exclude: Set<number>;
  topLevelOnly?: boolean;
  onChoose: (target: { id: number | null; name: string }) => void;
  onClose: () => void;
}) {
  const all = useMyProjects();
  const [choice, setChoice] = useState<string>("");
  const projects = all.data?.items ?? [];
  const rows = (
    topLevelOnly
      ? addableProjects(projects).map((project) => ({ project, depth: 0 }))
      : projectTree(projects)
  ).filter(({ project }) => !exclude.has(project.id));

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="mt-4 flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (choice === "top") onChoose({ id: null, name: "Projects" });
          const project = projects.find((p) => String(p.id) === choice);
          if (project) onChoose({ id: project.id, name: project.name });
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          {all.isPending ? (
            <p role="status" className="text-muted">
              Loading your projects…
            </p>
          ) : all.isError ? (
            <div role="alert" className="space-y-2">
              <p>We couldn’t load your projects. {errorMessage(all.error)}</p>
              <Button type="button" variant="secondary" onClick={() => void all.refetch()}>
                Try again
              </Button>
            </div>
          ) : rows.length === 0 && !allowTop ? (
            <p className="text-muted">There’s no other project to move it to yet.</p>
          ) : (
            <fieldset>
              <legend className="sr-only">Move to</legend>
              <ul className="space-y-1">
                {allowTop && (
                  <li>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                      <input
                        type="radio"
                        name="folder"
                        className="size-5 accent-thread"
                        checked={choice === "top"}
                        onChange={() => {
                          setChoice("top");
                        }}
                      />
                      <span className="font-semibold">Projects (top level)</span>
                    </label>
                  </li>
                )}
                {rows.map(({ project, depth }) => {
                  const path = folderPath(projects, project);
                  return (
                    <li
                      key={project.id}
                      style={{ paddingLeft: `${String((depth + (allowTop ? 1 : 0)) * 1.5)}rem` }}
                    >
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-wash">
                        <input
                          type="radio"
                          name="folder"
                          className="size-5 accent-thread"
                          checked={choice === String(project.id)}
                          onChange={() => {
                            setChoice(String(project.id));
                          }}
                        />
                        <FolderIcon className="size-6 shrink-0" />
                        <span className="break-words">
                          {project.name}
                          {path && (
                            <>
                              {" "}
                              <span className="sr-only">(in {path})</span>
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
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" disabled={!choice}>
            Move here
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
