import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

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
import { KindField } from "../components/KindField";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { NEW_PATTERN_KIND, type KindChoice } from "../lib/patternKind";
import { forgetUploadDraft, readUploadDraft, rememberUploadDraft } from "../lib/sessionUploadDraft";
import {
  hasErrors,
  validateDesigner,
  validateKindName,
  validateUploadFiles,
  validateProjectName,
  validateProjectSize,
  validateTitle,
  type FieldErrors,
} from "../lib/validation";
import type { AddedState } from "./LibraryPage";

type Field = "title" | "kindName" | "designer" | "file" | "newProject" | "size";

const FIELD_FOR_CODE: Record<string, Field> = {
  duplicate_title: "title",
  not_a_pdf: "file",
  file_too_large: "file",
  pdf_not_alone: "file",
  unreadable_image: "file",
  image_too_large: "file",
};

// PDFs, and photos from a camera or phone, which become one PDF.
const ACCEPTED_FILES =
  "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/heic,image/heif,.heic,.heif";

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
  // "Upload here" in a folder opens this form with that folder ticked, and
  // comes back to the folder afterwards.
  const [searchParams] = useSearchParams();
  const fromProject = Number(searchParams.get("project"));
  const fromProjectId = Number.isInteger(fromProject) && fromProject >= 1 ? fromProject : null;

  const [title, setTitle] = useState(restoredDraft?.title ?? "");
  const [designer, setDesigner] = useState(restoredDraft?.designer ?? "");
  const [designerTags, setDesignerTags] = useState<string[]>(restoredDraft?.designerTags ?? []);
  const [customTag, setCustomTag] = useState(restoredDraft?.customTag ?? "");
  const [files, setFiles] = useState<File[]>(restoredDraft?.files ?? []);
  const [errors, setErrors] = useState<FieldErrors<Field>>(restoredDraft?.errors ?? {});
  const [formError, setFormError] = useState<string | null>(restoredDraft?.formError ?? null);
  // Not kept in the session draft: the projects list is fetched fresh each visit.
  const [projectIds, setProjectIds] = useState<number[]>(fromProjectId ? [fromProjectId] : []);
  const [kind, setKind] = useState<KindChoice>(NEW_PATTERN_KIND);
  const [newProject, setNewProject] = useState("");
  const [size, setSize] = useState("");

  useEffect(() => {
    rememberUploadDraft(ownerId, {
      title,
      designer,
      designerTags,
      customTag,
      files,
      errors,
      formError,
    });
  }, [ownerId, title, designer, designerTags, customTag, files, errors, formError]);

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors<Field> = {
      title: validateTitle(title),
      kindName: validateKindName(kind.kindName),
      designer: validateDesigner(designer),
      file: validateUploadFiles(files),
      newProject: newProject.trim() ? validateProjectName(newProject) : undefined,
      size: validateProjectSize(size),
    };
    setErrors(found);
    if (hasErrors(found)) {
      focusFirstInvalid();
      return;
    }
    upload.mutate(
      {
        title: title.trim(),
        designer: designer.trim(),
        designerTags,
        kind: kind.kind,
        kindName: kind.kind === "other" ? kind.kindName.trim() : "",
        files,
      },
      {
        onSuccess: (pattern) => {
          forgetUploadDraft(ownerId);
          const state: AddedState = { added: pattern.title };
          // Back to the folder it came from, where the new PDF now shows; else the library.
          const done = fromProjectId ? `/projects/${String(fromProjectId)}` : "/patterns";
          if (projectIds.length === 0 && !newProject.trim()) {
            void navigate(done, { state });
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
              onSettled: () => void navigate(done, { state }),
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
    <section aria-labelledby="upload-heading" className="mx-auto max-w-5xl">
      <header className="border-b border-line pb-3">
        <h1 id="upload-heading" className="text-2xl font-semibold tracking-tight">
          Upload
        </h1>
        <p className="mt-1 text-sm text-muted">
          Upload a document and optionally file it into projects.
        </p>
      </header>
      <div className="mt-3">
        <form
          ref={formRef}
          noValidate
          onSubmit={handleSubmit}
          className="space-y-3 rounded-xl border border-line bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="flex items-center gap-2 border-b border-line pb-2">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-wash text-xs font-bold text-thread"
            >
              01
            </span>
            <div>
              <h2 className="text-sm font-semibold">Document details</h2>
            </div>
          </div>
          {formError && <Alert>{formError}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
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
          </div>
          <KindField
            value={kind}
            error={errors.kindName}
            disabled={upload.isPending}
            onChange={setKind}
          />
          {savedTags.isError && (
            <Alert>
              <span>
                We couldn’t load your saved Designer Tags. {errorMessage(savedTags.error)}
              </span>{" "}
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
            compact
            value={designerTags}
            onChange={setDesignerTags}
            customTagValue={customTag}
            onCustomTagChange={setCustomTag}
            savedTags={savedTags.data?.items.map(({ tag }) => tag)}
            disabled={upload.isPending}
          />
          <fieldset className="space-y-2 rounded-xl border border-line bg-paper/40 p-3">
            <legend className="px-2 font-semibold text-navy">File under projects (optional)</legend>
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
              <ul className="grid gap-1.5 sm:grid-cols-3">
                {projects.data.items.map((project) => (
                  <li key={project.id}>
                    <label className="inline-flex min-h-11 w-full items-center gap-3 rounded-xl border border-line bg-white px-3 py-1.5 transition-colors hover:border-sky/60 hover:bg-wash/50">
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
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Start a new project (optional)"
                name="newProject"
                hint="Give it a name to start a project and file this PDF under it."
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
            </div>
          </fieldset>
          <div className="border-t border-line pt-3">
            <div className="mb-2 flex items-center gap-2">
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-wash text-xs font-bold text-thread"
              >
                02
              </span>
              <div>
                <h2 className="text-sm font-semibold">Choose your files</h2>
              </div>
            </div>
            <FileField
              label="PDF or photos"
              hint="A PDF, or photos (JPG, PNG, HEIC) that become one PDF with a page each. Up to 100 MB."
              accept={ACCEPTED_FILES}
              multiple
              error={errors.file}
              selectedFiles={files}
              onChange={setFiles}
            />
          </div>
          {upload.isPending && (
            <p role="status" className="text-muted">
              Uploading… Large files and photos can take a minute. Keep this page open.
            </p>
          )}
          {fileNewPattern.isPending && (
            <p role="status" className="text-muted">
              Filing it under your projects…
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <Button type="submit" disabled={upload.isPending || fileNewPattern.isPending}>
              {upload.isPending ? "Uploading…" : "Upload"}
            </Button>
            <Link
              to={fromProjectId ? `/projects/${String(fromProjectId)}` : "/patterns"}
              className="inline-flex min-h-11 items-center rounded-md px-4 underline"
            >
              Cancel
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
