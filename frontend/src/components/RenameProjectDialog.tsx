import { useId, useRef, useState } from "react";

import { errorMessage, type OwnProject } from "../api/client";
import { useUpdateProject } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { validateProjectFabric, validateProjectName } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FieldError, fieldClasses, TextField } from "./TextField";

/** Rename a project or change its fabric description. */
export function RenameProjectDialog({
  project,
  onClose,
  onSaved,
}: {
  project: Pick<OwnProject, "id" | "name" | "fabric">;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateProject();
  const fabricId = useId();
  const fabricErrorId = `${fabricId}-error`;
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [name, setName] = useState(project.name);
  const [fabric, setFabric] = useState(project.fabric ?? "");
  const [errors, setErrors] = useState<{ name?: string; fabric?: string }>({});

  return (
    <Dialog title={`Rename “${project.name}”`} onClose={onClose} busy={update.isPending}>
      <form
        ref={formRef}
        noValidate
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const found = { name: validateProjectName(name), fabric: validateProjectFabric(fabric) };
          setErrors(found);
          if (found.name || found.fabric) {
            focusFirstInvalid();
            return;
          }
          update.mutate(
            { projectId: project.id, name: name.trim(), fabric: fabric.trim() },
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
        <div>
          <label htmlFor={fabricId} className="block font-semibold">
            Fabric description (optional)
          </label>
          <textarea
            id={fabricId}
            rows={2}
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
