import { useRef, useState } from "react";

import { errorMessage, type OwnProject } from "../api/client";
import { useUpdateProject } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { validateProjectName } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { TextField } from "./TextField";

/** Rename a project. */
export function RenameProjectDialog({
  project,
  onClose,
  onSaved,
}: {
  project: Pick<OwnProject, "id" | "name">;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateProject();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [name, setName] = useState(project.name);
  const [errors, setErrors] = useState<{ name?: string }>({});

  return (
    <Dialog title={`Rename “${project.name}”`} onClose={onClose} busy={update.isPending}>
      <form
        ref={formRef}
        noValidate
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const found = { name: validateProjectName(name) };
          setErrors(found);
          if (found.name) {
            focusFirstInvalid();
            return;
          }
          update.mutate(
            { projectId: project.id, name: name.trim() },
            {
              onSuccess: (saved) => {
                onSaved(`Saved “${saved.name}”.`);
              },
            },
          );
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
        {update.isError && <Alert>The project wasn’t saved. {errorMessage(update.error)}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? "Saving…" : "Save"}
          </Button>
          <Button type="button" variant="secondary" disabled={update.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
