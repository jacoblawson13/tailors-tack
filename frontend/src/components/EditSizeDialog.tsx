import { useRef, useState } from "react";

import { errorMessage } from "../api/client";
import { useUpdateFiledSize } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { validateProjectSize } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { TextField } from "./TextField";

/** Add, change or clear the size she is cutting of one pattern in one project. */
export function EditSizeDialog({
  projectId,
  projectName,
  patternId,
  patternTitle,
  size,
  onClose,
  onSaved,
}: {
  projectId: number;
  projectName: string;
  patternId: number;
  patternTitle: string;
  size: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateFiledSize();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [value, setValue] = useState(size ?? "");
  const [error, setError] = useState<string | undefined>();

  return (
    <Dialog
      title={`Size of “${patternTitle}” in “${projectName}”`}
      onClose={onClose}
      busy={update.isPending}
    >
      <form
        ref={formRef}
        noValidate
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const found = validateProjectSize(value);
          setError(found);
          if (found) {
            focusFirstInvalid();
            return;
          }
          const trimmed = value.trim();
          update.mutate(
            { projectId, patternId, size: trimmed },
            {
              onSuccess: () => {
                onSaved(
                  trimmed
                    ? `Saved size ${trimmed} for “${patternTitle}” in “${projectName}”.`
                    : `Cleared the size of “${patternTitle}” in “${projectName}”.`,
                );
              },
            },
          );
        }}
      >
        <TextField
          label="Size you are cutting (optional)"
          hint="For example, 12 graded to 14 at the hip. Leave it empty to clear it."
          value={value}
          error={error}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />
        {update.isError && <Alert>The size wasn’t saved. {errorMessage(update.error)}</Alert>}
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
