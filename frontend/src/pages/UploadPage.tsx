import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import {
  useCurrentUser,
  useDesignerTags,
  useFileNewPattern,
  useMyProjects,
  useSplitPattern,
  useUploadPattern,
} from "../api/queries";
import { usePatternFolders } from "../api/patternFolders";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { DesignerTagsField } from "../components/DesignerTagsField";
import { FileField } from "../components/FileField";
import { KindField } from "../components/KindField";
import {
  folderNameOf,
  PatternFolderField,
  type FolderChoice,
} from "../components/PatternFolderField";
import { SplitPartsField, type PartErrors } from "../components/SplitPartsField";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { kindLabel, NEW_PATTERN_KIND, type KindChoice } from "../lib/patternKind";
import { openPdf } from "../lib/pdf";
import { parsePages, partTitles, type PageRange, type Part } from "../lib/splitParts";
import { forgetUploadDraft, readUploadDraft, rememberUploadDraft } from "../lib/sessionUploadDraft";
import {
  hasErrors,
  validateDesigner,
  validateFolderName,
  validateKindName,
  validateUploadFiles,
  validateProjectName,
  validateProjectSize,
  validateTitle,
  type FieldErrors,
} from "../lib/validation";
import type { AddedState } from "./LibraryPage";

type Field = "title" | "kindName" | "designer" | "file" | "newProject" | "size" | "folder";

const FIELD_FOR_CODE: Record<string, Field> = {
  duplicate_title: "title",
  duplicate_group_name: "folder",
  not_a_pdf: "file",
  file_too_large: "file",
  pdf_not_alone: "file",
  unreadable_image: "file",
  image_too_large: "file",
};

// PDFs, and photos from a camera or phone, which become one PDF.
const ACCEPTED_FILES =
  "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/heic,image/heif,.heic,.heif";

const isPdfFile = (file: File) =>
  file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

let nextPartKey = 1;
const newPart = (): Part => ({ key: nextPartKey++, kind: NEW_PATTERN_KIND, pages: "" });

/** How many pages the upload will have: a PDF's own count, or one per photo. */
function usePageCount(files: readonly File[], enabled: boolean): number | null {
  const [counted, setCounted] = useState<{ files: readonly File[]; pages: number | null }>({
    files: [],
    pages: null,
  });
  const first = files[0];
  const onePdf = files.length === 1 && first !== undefined && isPdfFile(first);
  useEffect(() => {
    if (!enabled || !onePdf) return;
    const load = openPdf(first);
    let active = true;
    void load.promise
      .then((pdf) => {
        if (active) setCounted({ files, pages: pdf.pageCount });
      })
      .catch(() => {
        if (active) setCounted({ files, pages: null });
      });
    return () => {
      active = false;
      load.destroy();
    };
  }, [enabled, onePdf, first, files]);
  if (!enabled || files.length === 0) return null;
  if (!onePdf) return files.some(isPdfFile) ? null : files.length;
  return counted.files === files ? counted.pages : null;
}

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
  const split = useSplitPattern();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);
  // "Upload here" in a folder opens this form with that folder ticked, and
  // comes back to the folder afterwards.
  const [searchParams] = useSearchParams();
  const fromProject = Number(searchParams.get("project"));
  const fromProjectId = Number.isInteger(fromProject) && fromProject >= 1 ? fromProject : null;
  // "Upload to this folder" in a pattern folder opens this form with that folder picked.
  const fromFolder = Number(searchParams.get("folder"));
  const fromFolderId = Number.isInteger(fromFolder) && fromFolder >= 1 ? fromFolder : null;
  const folders = usePatternFolders();
  const [folder, setFolder] = useState<FolderChoice>(
    fromFolderId ? { mode: "existing", id: fromFolderId } : { mode: "new", name: "" },
  );

  const [typedTitle, setTitle] = useState(restoredDraft?.title ?? "");
  // Until she types her own, the title follows the folder: "Fall Dress - Pattern".
  const [titleTouched, setTitleTouched] = useState(Boolean(restoredDraft?.title));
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
  // Folded unless it already holds something: a folder's project, or restored tags.
  const [moreOpen, setMoreOpen] = useState(
    fromProjectId !== null ||
      (restoredDraft?.designerTags.length ?? 0) > 0 ||
      Boolean(restoredDraft?.customTag),
  );
  const [splitting, setSplitting] = useState(false);
  const folderName = folderNameOf(folder, folders.data?.items);
  // A split file's parts are named "<title> - <type>" already, so its title is the folder's.
  const title =
    titleTouched || !folderName
      ? typedTitle
      : splitting
        ? folderName
        : `${folderName} - ${kindLabel(kind.kind, kind.kindName.trim() || null)}`;
  const [parts, setParts] = useState<Part[]>(() => [newPart()]);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [partErrors, setPartErrors] = useState<Record<number, PartErrors>>({});
  const pageCount = usePageCount(files, splitting);
  const busy = upload.isPending || fileNewPattern.isPending || split.isPending;

  // Every part's pages, once they all read correctly; otherwise null.
  const ranges: PageRange[] | null = (() => {
    if (pageCount === null) return null;
    const read = parts.map((part) => parsePages(part.pages, pageCount));
    return read.every((r) => typeof r !== "string") ? read : null;
  })();
  const titles =
    ranges && title.trim()
      ? partTitles(
          title.trim(),
          parts.map((part, i) => ({ kind: part.kind, range: ranges[i] ?? { start: 1, end: 1 } })),
        )
      : null;

  const cancelTo = fromProjectId
    ? `/projects/${String(fromProjectId)}`
    : fromFolderId
      ? `/patterns?folder=${String(fromFolderId)}`
      : "/patterns";

  useEffect(() => {
    rememberUploadDraft(ownerId, {
      // A title that only follows the folder is worked out again, not remembered.
      title: titleTouched ? typedTitle : "",
      designer,
      designerTags,
      customTag,
      files,
      errors,
      formError,
    });
  }, [
    ownerId,
    titleTouched,
    typedTitle,
    designer,
    designerTags,
    customTag,
    files,
    errors,
    formError,
  ]);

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
      folder:
        folder.mode === "new"
          ? validateFolderName(folder.name)
          : folder.mode === "existing" && folder.id === null
            ? "Choose a pattern folder."
            : undefined,
    };
    // A problem inside the folded section opens it, so the error can be seen and focused.
    if (found.newProject || found.size) setMoreOpen(true);
    if (splitting) {
      found.kindName = undefined;
      const foundParts: Record<number, PartErrors> = {};
      for (const part of parts) {
        const read = pageCount === null ? null : parsePages(part.pages, pageCount);
        const pagesError =
          typeof read === "string"
            ? read
            : read === null && !found.file
              ? "Wait for the file’s pages to be counted."
              : undefined;
        const kindNameError =
          part.kind.kind === "other" && !part.kind.fromList
            ? validateKindName(part.kind.kindName)
            : undefined;
        if (pagesError || kindNameError) {
          foundParts[part.key] = { pages: pagesError, kindName: kindNameError };
        }
      }
      if (
        !found.file &&
        titles &&
        new Set(titles.map((t) => t.toLowerCase())).size < titles.length
      ) {
        const last = parts[parts.length - 1];
        if (last) foundParts[last.key] = { pages: "Two parts would have the same name." };
      }
      setPartErrors(foundParts);
      setErrors(found);
      if (hasErrors(found) || Object.keys(foundParts).length > 0) {
        focusFirstInvalid();
        return;
      }
    } else {
      setPartErrors({});
      setErrors(found);
      if (hasErrors(found)) {
        focusFirstInvalid();
        return;
      }
    }
    const firstKind = splitting ? (parts[0]?.kind ?? kind) : kind;
    upload.mutate(
      {
        title: title.trim(),
        designer: designer.trim(),
        designerTags,
        kind: firstKind.kind,
        kindName: firstKind.kind === "other" ? firstKind.kindName.trim() : "",
        files,
        folder:
          folder.mode === "new"
            ? { newName: folder.name.trim() }
            : folder.mode === "existing" && folder.id !== null
              ? { id: folder.id }
              : undefined,
      },
      {
        onSuccess: (pattern) => {
          forgetUploadDraft(ownerId);
          void afterUpload(pattern.id, pattern.title);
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

  /** File it under the chosen projects, split it if asked, then go back. */
  async function afterUpload(patternId: number, uploadedTitle: string) {
    const state: AddedState = { added: uploadedTitle, folder: folderName ?? undefined };
    // Back to where it was started from, where the new file now shows; else the library.
    const done = cancelTo;
    // The file is saved either way; filing reports its own failures.
    if (projectIds.length > 0 || newProject.trim()) {
      const filed = await fileNewPattern
        .mutateAsync({ patternId, projectIds, newProjectName: newProject, size })
        .catch(() => null);
      if (filed) {
        state.filedUnder = filed.filed.map((f) => f.project_id);
        state.notFiled = filed.failed;
      }
    }
    // Filing comes first, so each part is filed where the whole file was.
    if (splitting && ranges) {
      try {
        const result = await split.mutateAsync({
          patternId,
          mode: "parts",
          keep_original: keepOriginal,
          ranges: ranges.map((range, i) => {
            const part = parts[i]?.kind ?? NEW_PATTERN_KIND;
            return {
              ...range,
              kind: part.kind,
              kind_name: part.kind === "other" ? part.kindName.trim() || null : null,
            };
          }),
        });
        state.addedParts = result.outputs.map((output) => output.title);
        state.keptOriginal = !result.original_replaced;
      } catch (error) {
        state.notSplit = errorMessage(error);
      }
    }
    void navigate(done, { state });
  }

  return (
    <section aria-labelledby="upload-heading" className="mx-auto max-w-3xl">
      <h1 id="upload-heading" className="text-2xl font-semibold tracking-tight">
        Upload
      </h1>
      <form
        ref={formRef}
        noValidate
        onSubmit={handleSubmit}
        className="mt-3 space-y-4 rounded-xl border border-line bg-white p-4 shadow-sm sm:p-5"
      >
        {formError && <Alert>{formError}</Alert>}
        <FileField
          label="File"
          hint="A PDF, or photos (JPG, PNG, HEIC). Up to 100 MB."
          accept={ACCEPTED_FILES}
          multiple
          error={errors.file}
          selectedFiles={files}
          onChange={setFiles}
        />
        <PatternFolderField
          value={folder}
          error={errors.folder}
          disabled={busy}
          onChange={setFolder}
        />
        <label className="inline-flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="size-5"
            checked={splitting}
            disabled={busy}
            onChange={(event) => {
              setSplitting(event.target.checked);
              setPartErrors({});
            }}
          />
          <span>
            <span className="font-semibold">Split file</span>
            <span className="text-muted"> into parts, such as pattern and instructions</span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Title"
            name="title"
            value={title}
            error={errors.title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleTouched(true);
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
        {splitting ? (
          <SplitPartsField
            parts={parts}
            errors={partErrors}
            pageCount={pageCount}
            titles={titles}
            keepOriginal={keepOriginal}
            onKeepOriginalChange={setKeepOriginal}
            disabled={busy}
            onChange={(key, next) => {
              setParts((all) => all.map((part) => (part.key === key ? next : part)));
            }}
            onAdd={() => {
              setParts((all) => [...all, newPart()]);
            }}
            onRemove={(key) => {
              setParts((all) => all.filter((part) => part.key !== key));
            }}
          />
        ) : (
          <KindField value={kind} error={errors.kindName} disabled={busy} onChange={setKind} />
        )}

        <div className="rounded-xl border border-line">
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls="upload-more-options"
            className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold hover:bg-wash"
            onClick={() => {
              setMoreOpen(!moreOpen);
            }}
          >
            <span
              aria-hidden="true"
              className={`inline-block w-4 text-navy transition-transform ${moreOpen ? "rotate-90" : ""}`}
            >
              ▸
            </span>
            Tags and projects
            <span className="text-sm font-normal text-muted">(optional)</span>
          </button>
          <div
            id="upload-more-options"
            hidden={!moreOpen}
            className="space-y-3 border-t border-line p-3"
          >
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
              disabled={busy}
            />
            <fieldset className="space-y-2">
              <legend className="font-semibold">Projects</legend>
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
              ) : projects.data.items.length === 0 ? null : (
                <ul className="grid gap-1.5 sm:grid-cols-3">
                  {projects.data.items.map((project) => (
                    <li key={project.id}>
                      <label className="inline-flex min-h-11 w-full items-center gap-3 rounded-xl border border-line bg-white px-3 py-1.5 transition-colors hover:border-sky/60 hover:bg-wash/50">
                        <input
                          type="checkbox"
                          className="size-5"
                          checked={projectIds.includes(project.id)}
                          disabled={busy}
                          onChange={(event) => {
                            const { checked } = event.target;
                            setProjectIds((ids) =>
                              checked
                                ? [...ids, project.id]
                                : ids.filter((id) => id !== project.id),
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
                  label="New project (optional)"
                  name="newProject"
                  value={newProject}
                  error={errors.newProject}
                  disabled={busy}
                  onChange={(e) => {
                    setNewProject(e.target.value);
                  }}
                />
                <TextField
                  label="Size you are cutting (optional)"
                  name="size"
                  hint="Such as 12 or M."
                  value={size}
                  error={errors.size}
                  disabled={busy}
                  onChange={(e) => {
                    setSize(e.target.value);
                  }}
                />
              </div>
            </fieldset>
          </div>
        </div>

        {upload.isPending && (
          <p role="status" className="text-muted">
            Uploading… Large files can take a minute.
          </p>
        )}
        {fileNewPattern.isPending && (
          <p role="status" className="text-muted">
            Adding it to your projects…
          </p>
        )}
        {split.isPending && (
          <p role="status" className="text-muted">
            Splitting it into parts…
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <Button type="submit" disabled={busy}>
            {upload.isPending ? "Uploading…" : "Upload"}
          </Button>
          <Link
            to={cancelTo}
            className="inline-flex min-h-11 items-center rounded-md px-4 underline"
          >
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}
