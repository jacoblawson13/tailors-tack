import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { errorMessage } from "../api/client";
import { useDeletedProjects, useRestoreProject } from "../api/queries";
import { formatDate, formatDaysLeft } from "../lib/format";
import { Button } from "./Button";
import { FolderIcon } from "./icons";

/**
 * Project folders in Recently Deleted, each with Restore. Restoring brings back the
 * folder and the folders deleted with it. Their PDFs never left her library, so they
 * show in the folder again straight away.
 */
export function DeletedProjects() {
  const deleted = useDeletedProjects();
  const restore = useRestoreProject();
  const [restored, setRestored] = useState<{ id: number; name: string } | null>(null);
  const [failed, setFailed] = useState("");
  const messageRef = useRef<HTMLParagraphElement>(null);

  // The folder's row is gone, so focus moves to the message about it.
  useEffect(() => {
    if (restored) messageRef.current?.focus();
  }, [restored]);

  return (
    <section aria-labelledby="deleted-projects-heading" className="mt-10">
      <h2 id="deleted-projects-heading" className="text-xl font-semibold">
        Deleted projects
      </h2>
      <p className="mt-1 text-sm text-muted">
        Deleting a project never deletes its files. Restoring it brings back its folders, with its
        files in them.
      </p>
      {restored && (
        <p
          ref={messageRef}
          tabIndex={-1}
          role="status"
          className="mt-3 rounded-md border border-ink/20 bg-white p-3"
        >
          <span aria-hidden="true">✓ </span>Restored{" "}
          <Link to={`/projects/${String(restored.id)}`} className="text-thread underline">
            “{restored.name}”
          </Link>{" "}
          to your projects.
        </p>
      )}
      {failed && (
        <p role="alert" className="mt-3 font-medium text-danger">
          <span aria-hidden="true">! </span>
          {failed}
        </p>
      )}
      <div className="mt-3">
        {deleted.isPending ? (
          <p role="status" className="text-muted">
            Loading deleted projects…
          </p>
        ) : deleted.isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load deleted projects. {errorMessage(deleted.error)}</p>
            <Button
              variant="secondary"
              disabled={deleted.isRefetching}
              onClick={() => void deleted.refetch()}
            >
              {deleted.isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : deleted.data.items.length === 0 ? (
          <p className="text-muted">No deleted projects.</p>
        ) : (
          <ul
            aria-label="Deleted projects"
            className="divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white"
          >
            {deleted.data.items.map((project) => (
              <li key={project.id} className="flex flex-wrap items-center gap-3 p-4">
                <FolderIcon className="size-8 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold break-words">{project.name}</p>
                  {project.deleted_at && project.purge_at && (
                    <p className="text-sm text-muted">
                      Deleted {formatDate(project.deleted_at)} · {formatDaysLeft(project.purge_at)}
                    </p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  aria-label={`Restore ${project.name}`}
                  disabled={restore.isPending}
                  onClick={() => {
                    setFailed("");
                    restore.mutate(project.id, {
                      onSuccess: (back) => {
                        setRestored({ id: back.id, name: back.name });
                      },
                      onError: (error) => {
                        setFailed(`“${project.name}” wasn’t restored. ${errorMessage(error)}`);
                      },
                    });
                  }}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
