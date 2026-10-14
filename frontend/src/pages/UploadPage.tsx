import { useRef, useState, type SubmitEvent } from "react";
import { Link, useNavigate } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { useDesignerTags, useUploadPattern } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { DesignerTagsField } from "../components/DesignerTagsField";
import { FileField } from "../components/FileField";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import {
  hasErrors,
  validateDesigner,
  validatePdfFile,
  validateTitle,
  type FieldErrors,
} from "../lib/validation";
import type { AddedState } from "./LibraryPage";

type Field = "title" | "designer" | "file";

const FIELD_FOR_CODE: Record<string, Field> = {
  duplicate_title: "title",
  not_a_pdf: "file",
  file_too_large: "file",
};

export function UploadPage() {
  const navigate = useNavigate();
  const upload = useUploadPattern();
  const savedTags = useDesignerTags();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);

  const [title, setTitle] = useState("");
  const [designer, setDesigner] = useState("");
  const [designerTags, setDesignerTags] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors<Field> = {
      title: validateTitle(title),
      designer: validateDesigner(designer),
      file: validatePdfFile(file),
    };
    setErrors(found);
    if (hasErrors(found) || !file) {
      focusFirstInvalid();
      return;
    }
    upload.mutate(
      { title: title.trim(), designer: designer.trim(), designerTags, file },
      {
        onSuccess: (pattern) => {
          const state: AddedState = { added: pattern.title };
          void navigate("/patterns", { state });
        },
        onError: (error) => {
          const field = error instanceof ApiError ? FIELD_FOR_CODE[error.code] : undefined;
          if (field) {
            setErrors({ [field]: error.message });
            focusFirstInvalid();
          } else {
            setFormError(errorMessage(error));
          }
        },
      },
    );
  }

  return (
    <section aria-labelledby="upload-heading" className="mx-auto max-w-xl">
      <h1 id="upload-heading" className="text-2xl font-semibold">
        Add a pattern
      </h1>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="mt-6 space-y-5">
        {formError && <Alert>{formError}</Alert>}
        <TextField
          label="Title"
          name="title"
          value={title}
          error={errors.title}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
        />
        <TextField
          label="Designer (optional)"
          name="designer"
          value={designer}
          error={errors.designer}
          onChange={(e) => {
            setDesigner(e.target.value);
          }}
        />
        {savedTags.isError && (
          <Alert>
            <span>We couldn’t load your saved Designer Tags. {errorMessage(savedTags.error)}</span>{" "}
            <Button
              type="button"
              variant="secondary"
              disabled={savedTags.isRefetching}
              onClick={() => void savedTags.refetch()}
            >
              {savedTags.isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </Alert>
        )}
        <DesignerTagsField
          value={designerTags}
          onChange={setDesignerTags}
          savedTags={savedTags.data?.items.map(({ tag }) => tag)}
          disabled={upload.isPending}
        />
        <FileField
          label="Pattern PDF"
          hint="PDF files up to 100 MB."
          error={errors.file}
          onChange={setFile}
        />
        {upload.isPending && (
          <p role="status" className="text-muted">
            Uploading… Large PDFs can take a minute. Keep this page open.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={upload.isPending}>
            {upload.isPending ? "Uploading…" : "Upload pattern"}
          </Button>
          <Link
            to="/patterns"
            className="inline-flex min-h-11 items-center rounded-md px-4 underline"
          >
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}
