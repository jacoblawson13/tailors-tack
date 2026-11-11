import { errorMessage, type OwnProject, type ProjectDeleteResult } from "../api/client";
import { useDeleteProject } from "../api/queries";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/** The sentence she sees after deleting a folder, naming the PDFs that stay in her library. */
export function deletedMessage(name: string, result: ProjectDeleteResult): string {
  // “A”, “B” and “C”
  const list = (titles: string[]) => {
    const q = titles.map((t) => `“${t}”`);
    const last = q.pop() ?? "";
    return q.length ? `${q.join(", ")} and ${last}` : last;
  };
  const parts = [`Deleted “${name}”${result.folder_count ? " and the folders inside it" : ""}.`];
  const kept = result.kept_patterns;
  if (kept.length) {
    parts.push(`${list(kept)} ${kept.length === 1 ? "is" : "are"} still in your library.`);
  }
  return parts.join(" ");
}

/**
 * "Delete this folder?" The folder and the folders inside it go to Recently Deleted;
 * the PDFs in them are never deleted with it and stay in her library (backlog item 11).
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
        The folder and any folders inside it go to Recently Deleted for 30 days. The files in it are
        not deleted: they stay in your library, with their clips, notes and drawings.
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
