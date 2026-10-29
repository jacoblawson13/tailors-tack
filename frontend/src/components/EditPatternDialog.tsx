import { useRef, useState } from "react";

import { ApiError, errorMessage, type Pattern } from "../api/client";
import { useUpdatePattern } from "../api/queries";
import { useFocusFirstInvalid } from "../lib/focus";
import { kindChoiceOf, type KindChoice } from "../lib/patternKind";
import { validateDesigner, validateKindName, validateTitle } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { KindField } from "./KindField";
import { TextField } from "./TextField";

/** Change a PDF's title, what it is, or its designer after it was uploaded. */
export function EditPatternDialog({
  pattern,
  onClose,
  onSaved,
}: {
  pattern: Pick<Pattern, "id" | "title" | "designer" | "kind" | "kind_name">;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdatePattern(pattern.id);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  const [title, setTitle] = useState(pattern.title);
  const [designer, setDesigner] = useState(pattern.designer ?? "");
  const [kind, setKind] = useState<KindChoice>(() => kindChoiceOf(pattern));
  const [errors, setErrors] = useState<{
    title?: string | undefined;
    kindName?: string | undefined;
    designer?: string | undefined;
  }>({});
  // A taken title is the title box's problem, so the server's message goes there.
  const taken = update.error instanceof ApiError && update.error.code === "duplicate_title";

  return (
    <Dialog title={`Edit “${pattern.title}”`} onClose={onClose} busy={update.isPending}>
      <form
        ref={formRef}
        noValidate
        className="mt-4 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const found = {
            title: validateTitle(title),
            kindName: validateKindName(kind.kindName),
            designer: validateDesigner(designer),
          };
          setErrors(found);
          if (found.title || found.kindName || found.designer) {
            focusFirstInvalid();
            return;
          }
          update.mutate(
            {
              title: title.trim(),
              designer: designer.trim() || null,
              kind: kind.kind,
              kind_name: kind.kind === "other" ? kind.kindName.trim() || null : null,
            },
            {
              onSuccess: (saved) => {
                onSaved(`Saved “${saved.title}”.`);
              },
              onError: () => {
                focusFirstInvalid();
              },
            },
          );
        }}
      >
        <TextField
          label="Title"
          value={title}
          maxLength={200}
          error={errors.title ?? (taken ? errorMessage(update.error) : undefined)}
          onChange={(event) => {
            setTitle(event.target.value);
            update.reset();
          }}
        />
        <KindField
          value={kind}
          error={errors.kindName}
          disabled={update.isPending}
          onChange={setKind}
        />
        <TextField
          label="Designer (optional)"
          value={designer}
          maxLength={200}
          error={errors.designer}
          onChange={(event) => {
            setDesigner(event.target.value);
          }}
        />
        {update.isError && !taken && (
          <Alert>The pattern wasn’t saved. {errorMessage(update.error)}</Alert>
        )}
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
