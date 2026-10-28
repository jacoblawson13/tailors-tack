import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Link, useNavigate } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import {
  useCurrentUser,
  useDesignerTags,
  useFileNewPattern,
  useMyProjects,
  useUploadPattern,
} from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { DesignerTagsField } from "../components/DesignerTagsField";
import { FileField } from "../components/FileField";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { forgetUploadDraft, readUploadDraft, rememberUploadDraft } from "../lib/sessionUploadDraft";
import {
  hasErrors,
  validateDesigner,
  validatePdfFile,
  validateProjectName,
  validateProjectSize,
  validateTitle,
  type FieldErrors,
} from "../lib/validation";
import type { AddedState } from "./LibraryPage";

type Field = "title" | "designer" | "file" | "newProject" | "size";

const FIELD_FOR_CODE: Record<string, Field> = {
  duplicate_title: "title",
  not_a_pdf: "file",
  file_too_large: "file",
};

export function UploadPage() {
  const navigate = useNavigate();
  // RequireAuth has already loaded this identity before mounting UploadPage.
  const { data: currentUser } = useCurrentUser();
  const ownerId = currentUser?.id;
  const [restoredDraft] = useState(() => readUploadDraft(ownerId));
  const upload = useUploadPattern();
  const savedTags = useDesignerTags();
  const projects = useMyProjects();
  const fileNewPattern = useFileNewPattern();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);

  const [title, setTitle] = useState(restoredDraft?.title ?? "");
  const [designer, setDesigner] = useState(restoredDraft?.designer ?? "");
  const [designerTags, setDesignerTags] = useState<string[]>(restoredDraft?.designerTags ?? []);
  const [customTag, setCustomTag] = useState(restoredDraft?.customTag ?? "");
  const [file, setFile] = useState<File | null>(restoredDraft?.file ?? null);
  const [errors, setErrors] = useState<FieldErrors<Field>>(restoredDraft?.errors ?? {});
  const [formError, setFormError] = useState<string | null>(restoredDraft?.formError ?? null);
  // Not kept in the session draft: the projects list is fetched fresh each visit.
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [newProject, setNewProject] = useState("");
  const [size, setSize] = useState("");

  useEffect(() => {
    rememberUploadDraft(ownerId, {
      title,
      designer,
      designerTags,
      customTag,
      file,
      errors,
      formError,
    });
  }, [ownerId, title, designer, designerTags, customTag, file, errors, formError]);

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors<Field> = {
      title: validateTitle(title),
      designer: validateDesigner(designer),
      file: validatePdfFile(file),
      newProject: newProject.trim() ? validateProjectName(newProject) : undefined,
      size: validateProjectSize(size),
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
          forgetUploadDraft(ownerId);
          const state: AddedState = { added: pattern.title };
          if (projectIds.length === 0 && !newProject.trim()) {
            void navigate("/patterns", { state });
            return;
          }
          // The pattern is saved either way; filing reports its own failures.
          fileNewPattern.mutate(
            { patternId: pattern.id, projectIds, newProjectName: newProject, size },
            {
              onSuccess: (result) => {
                state.filedUnder = result.filed.map((f) => f.project_id);
                state.notFiled = result.failed;
              },
              onSettled: () => void navigate("/patterns", { state }),
            },
          );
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
          customTagValue={customTag}
          onCustomTagChange={setCustomTag}
          savedTags={savedTags.data?.items.map(({ tag }) => tag)}
          disabled={upload.isPending}
        />
        <fieldset className="space-y-3 rounded-md border border-ink/20 p-4">
          <legend className="px-1 font-semibold">File under projects (optional)</legend>
          {projects.isPending ? (
            <p role="status" className="text-sm text-muted">
              Loading your projects…
            </p>
          ) : projects.isError ? (
            <Alert>
              <span>We couldn’t load your projects. {errorMessage(projects.error)}</span>{" "}
              <Button
                type="button"
                variant="secondary"
                disabled={projects.isRefetching}
                onClick={() => void projects.refetch()}
              >
                {projects.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </Alert>
          ) : projects.data.items.length === 0 ? (
            <p className="text-sm text-muted">You have no projects yet. Start one below.</p>
          ) : (
            <ul className="space-y-1">
              {projects.data.items.map((project) => (
                <li key={project.id}>
                  <label className="inline-flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={projectIds.includes(project.id)}
                      disabled={upload.isPending}
                      onChange={(event) => {
                        const { checked } = event.target;
                        setProjectIds((ids) =>
                          checked ? [...ids, project.id] : ids.filter((id) => id !== project.id),
                        );
                      }}
                    />
                    {project.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <TextField
            label="Start a new project (optional)"
            name="newProject"
            hint="Give it a name to start a project and file this pattern under it."
            value={newProject}
            error={errors.newProject}
            disabled={upload.isPending}
            onChange={(e) => {
              setNewProject(e.target.value);
            }}
          />
          <TextField
            label="Size you are cutting (optional)"
            name="size"
            hint="As the pattern names it, such as 12 or M. Used for every project chosen here."
            value={size}
            error={errors.size}
            disabled={upload.isPending}
            onChange={(e) => {
              setSize(e.target.value);
            }}
          />
        </fieldset>
        <FileField
          label="Pattern PDF"
          hint="PDF files up to 100 MB."
          error={errors.file}
          selectedFile={file}
          onChange={setFile}
        />
        {upload.isPending && (
          <p role="status" className="text-muted">
            Uploading… Large PDFs can take a minute. Keep this page open.
          </p>
        )}
        {fileNewPattern.isPending && (
          <p role="status" className="text-muted">
            Filing it under your projects…
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={upload.isPending || fileNewPattern.isPending}>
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
