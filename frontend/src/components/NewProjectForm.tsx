import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type OwnProject } from "../api/client";
import { useCreateOwnProject } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { validateProjectFabric, validateProjectName } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { FieldError, fieldClasses, TextField } from "./TextField";

/** Start a project (a folder), at the top of Projects or inside `parentId`. */
export function NewProjectForm({
  parentId = null,
  label = "New project",
  onSaved,
  onCancel,
}: {
  parentId?: number | null;
  label?: string;
  onSaved: (project: OwnProject) => void;
  onCancel: () => void;
}) {
  const createProject = useCreateOwnProject();
  const isFolder = parentId !== null;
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
      aria-label={label}
      className="max-w-2xl space-y-4 rounded-2xl border border-line bg-white p-5 shadow-[0_4px_24px_rgb(7_70_106/0.06)] sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        const found = { name: validateProjectName(name), fabric: validateProjectFabric(fabric) };
        setErrors(found);
        if (found.name || found.fabric) {
          focusFirstInvalid();
          return;
        }
        createProject.mutate(
          { name: name.trim(), fabric: fabric.trim(), parentId },
          { onSuccess: onSaved },
        );
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !createProject.isPending) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <TextField
        label={isFolder ? "Folder name" : "Project name"}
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
      {createProject.isError && (
        <Alert>
          The {isFolder ? "folder" : "project"} wasn’t saved. {errorMessage(createProject.error)}
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={createProject.isPending}>
          {createProject.isPending ? "Saving…" : isFolder ? "Save folder" : "Save project"}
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
