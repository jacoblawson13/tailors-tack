import { errorMessage, type OwnProject, type ProjectDeleteResult } from "../api/client";
import { useDeleteProject } from "../api/queries";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/** The sentence she sees after deleting a folder: what went, and what stayed. */
export function deletedMessage(name: string, result: ProjectDeleteResult): string {
  const list = (titles: string[]) => titles.map((t) => `“${t}”`).join(", ");
  const parts = [`Deleted “${name}”${result.folder_count ? " and the folders inside it" : ""}.`];
  if (result.trashed_patterns.length) {
    parts.push(
      `Your patterns in this folder have been moved to Recently Deleted: ${list(result.trashed_patterns)}.`,
    );
  }
  if (result.kept_patterns.length) {
    parts.push(
      `${list(result.kept_patterns)} ${result.kept_patterns.length === 1 ? "stays" : "stay"} in your library, because ${result.kept_patterns.length === 1 ? "it is" : "they are"} in another project too.`,
    );
  }
  return parts.join(" ");
}

/**
 * "Delete this folder?" Patterns only in this folder (or folders inside it) go to
 * Recently Deleted with it; patterns also in another project stay where they are.
 */
export function DeleteProjectDialog({
  project,
  onClose,
  onDeleted,
}: {
  project: Pick<OwnProject, "id" | "name">;
  onClose: () => void;
  onDeleted: (message: string) => void;
}) {
  const remove = useDeleteProject();
  return (
    <Dialog title={`Delete “${project.name}”?`} onClose={onClose} busy={remove.isPending}>
      <p className="mt-3">
        The folder and any folders inside it go to Recently Deleted for 30 days. Patterns that are
        only in this folder go to Recently Deleted too. Patterns that are also in another project
        stay in your library.
      </p>
      {remove.isError && <Alert>The project wasn’t deleted. {errorMessage(remove.error)}</Alert>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button
          variant="danger"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(project.id, {
              onSuccess: (result) => {
                onDeleted(deletedMessage(project.name, result));
              },
            });
          }}
        >
          {remove.isPending ? "Deleting…" : "Delete project"}
        </Button>
        <Button variant="secondary" disabled={remove.isPending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
