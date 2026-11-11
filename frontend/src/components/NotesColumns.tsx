import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Note } from "../api/client";
import {
  useCreateNote,
  useDeleteNote,
  useEditNote,
  useNotes,
  usePattern,
  useProjects,
} from "../api/queries";
import { validateNoteBody } from "../lib/validation";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { Alert } from "./Alert";
import { AssignProjectsDialog } from "./AssignProjectsDialog";
import { Button } from "./Button";
import { ConfirmPanel } from "./ConfirmPanel";
import { EditSizeDialog } from "./EditSizeDialog";
import { FieldError, fieldClasses } from "./TextField";

/** What she is doing in the notes. Every step but browsing belongs to one page. */
type Mode =
  | { kind: "browsing" }
  | { kind: "adding"; pageNumber: number; projectId: number | null }
  | { kind: "editing"; pageNumber: number; noteId: number }
  | { kind: "deleting"; pageNumber: number; noteId: number };

/** What to focus when a step ends. */
type FocusTarget =
  | { to: "add"; projectId: number | null }
  | { to: "edit"; noteId: number }
  | { to: "message"; scope: Tab };

/** Add buttons and messages are keyed by scope: the pattern's own notes, or one project's. */
const scopeKey = (projectId: number | null) => (projectId === null ? "pattern" : projectId);

/** Which list a narrow screen shows: there is room for only one at a time. */
type Tab = "project" | "pattern";

const BROWSING: Mode = { kind: "browsing" };

/**
 * Preserve two PDF-note columns: selected-project-origin notes on the left;
 * all other project origins and legacy notes on the right. Switching projects
 * only changes which column a note occupies, never its visibility or owner.
 * New notes require a selected project. Existing notes remain readable offline.
 */
export function NotesColumns({
  patternId,
  currentPage,
  editing,
  sheetHidden,
  wideHidden,
  onSheetHiddenChange,
  onShowPage,
}: {
  patternId: number;
  currentPage: number;
  /** Edit notes is on: show the Add, Edit and Delete buttons. */
  editing: boolean;
  /** Narrow screens: she folded the sheet down to its tab bar. */
  sheetHidden: boolean;
  /** Wide screens only: hide both columns without affecting the mobile sheet. */
  wideHidden: boolean;
  onSheetHiddenChange: (hidden: boolean) => void;
  /** Bring a note's page into view in the PDF (backlog item 8). */
  onShowPage: (pageNumber: number) => void;
}) {
  const online = useOnlineStatus();
  const canEdit = online && editing;
  const projectColumnId = useId();
  const patternColumnId = useId();
  const [mode, setMode] = useState<Mode>(BROWSING);
  const [message, setMessage] = useState<{ pageNumber: number; scope: Tab; text: string } | null>(
    null,
  );
  const [assigning, setAssigning] = useState(false);
  const [sizeProjectId, setSizeProjectId] = useState<number | null>(null);
  const [sizeMessage, setSizeMessage] = useState("");
  const [chosenTab, setChosenTab] = useState<Tab | null>(null);
  // Turning Edit notes off (or going offline) drops a half-finished step.
  const [couldEdit, setCouldEdit] = useState(canEdit);
  if (couldEdit !== canEdit) {
    setCouldEdit(canEdit);
    if (!canEdit) setMode(BROWSING);
  }
  // Where focus goes once the change she just made has rendered.
  const focusNext = useRef<FocusTarget | null>(null);
  const shownPage = mode.kind === "browsing" ? currentPage : mode.pageNumber;

  const pattern = usePattern(patternId);
  const [selectedProjectId, selectProject] = useSelectedProjectId();
  const projects = useProjects(patternId);
  const projectList = projects.data?.items ?? [];
  const project = projectList.find((p) => p.id === selectedProjectId) ?? projectList[0] ?? null;

  const notes = useNotes(patternId, shownPage);
  const createNote = useCreateNote(patternId);
  const editNote = useEditNote(patternId);
  const deleteNote = useDeleteNote(patternId);

  const addButtons = useRef(new Map<string | number, HTMLButtonElement>());
  const editButtons = useRef(new Map<number, HTMLButtonElement>());
  const messages = useRef(new Map<Tab, HTMLParagraphElement>());

  // After every render: the button or message to focus only exists once it has rendered.
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target.to === "add") addButtons.current.get(scopeKey(target.projectId))?.focus();
    if (target.to === "edit") editButtons.current.get(target.noteId)?.focus();
    if (target.to === "message") messages.current.get(target.scope)?.focus();
  });

  function start(next: Mode) {
    createNote.reset();
    editNote.reset();
    deleteNote.reset();
    setMessage(null);
    setMode(next);
  }

  function finish(projectId: number | null, text: string) {
    const scope: Tab = project && projectId === project.id ? "project" : "pattern";
    setMessage({ pageNumber: shownPage, scope, text });
    focusNext.current = { to: "message", scope };
    setMode(BROWSING);
  }

  function cancel(focus: FocusTarget) {
    focusNext.current = focus;
    setMode(BROWSING);
  }

  function registerEditButton(noteId: number, button: HTMLButtonElement | null) {
    if (button) editButtons.current.set(noteId, button);
    else editButtons.current.delete(noteId);
  }

  function registerAddButton(projectId: number | null, button: HTMLButtonElement | null) {
    if (button) addButtons.current.set(scopeKey(projectId), button);
    else addButtons.current.delete(scopeKey(projectId));
  }

  function registerMessage(scope: Tab, element: HTMLParagraphElement | null) {
    if (element) messages.current.set(scope, element);
    else messages.current.delete(scope);
  }

  const items = notes.data?.items ?? [];
  const pageLabel = String(shownPage);
  const patternSection: NoteSection = {
    projectId: null,
    notes: items.filter((note) => !project || note.project_id !== project.id),
    empty: "No other notes on this page.",
    addLabel: "",
    formLabel: "",
    allowAdd: false,
  };
  const projectSection: NoteSection | null = project && {
    projectId: project.id,
    notes: items.filter((note) => note.project_id === project.id),
    empty: `No ${project.name} notes on this page.`,
    addLabel: `Add a note for ${project.name}`,
    formLabel: `New note for ${project.name}, page ${pageLabel}`,
    allowAdd: true,
  };

  const tab: Tab = chosenTab ?? (project ? "project" : "pattern");
  // Turning on Edit notes always unfolds the sheet: there would be nothing to edit.
  const folded = sheetHidden && !canEdit;
  // Narrow screens only (`max-lg:`): the list not chosen, or both while folded, hide.
  const narrowHidden = (scope: Tab) => (folded || tab !== scope ? "max-lg:hidden" : "");
  const columnClasses = `min-w-0 overflow-y-auto px-2.5 pb-2.5 ${canEdit ? "max-h-[32dvh]" : "max-h-[19dvh]"} lg:sticky lg:top-[calc(var(--app-header-height)+var(--pdf-toolbar-height)+0.5rem)] lg:row-start-1 lg:mt-4 lg:max-h-[72dvh] lg:rounded-2xl lg:border lg:border-line lg:bg-white/95 lg:p-3 lg:shadow-[0_4px_18px_rgb(7_70_106/0.06)] ${wideHidden ? "lg:hidden" : ""}`;

  const sectionProps = {
    loaded: notes.isSuccess,
    canEdit,
    mode,
    shownPage,
    createNote,
    editNote,
    deleteNote,
    onStart: start,
    onFinish: finish,
    onCancel: cancel,
    onShowPage,
    registerEditButton,
    registerAddButton,
  };

  function statusLine(scope: Tab) {
    return (
      <p
        ref={(element) => {
          registerMessage(scope, element);
        }}
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm font-medium empty:hidden"
      >
        {message?.pageNumber === shownPage && message.scope === scope ? message.text : ""}
      </p>
    );
  }

  // The column she is writing, editing or deleting in, if any.
  const busyNote =
    mode.kind === "editing" || mode.kind === "deleting"
      ? items.find((note) => note.id === mode.noteId)
      : undefined;
  const busyProjectId =
    mode.kind === "adding" ? mode.projectId : busyNote ? busyNote.project_id : undefined;
  const busyScope: Tab | null =
    busyProjectId === undefined
      ? null
      : project && busyProjectId === project.id
        ? "project"
        : "pattern";

  function stillOnPage(scope: Tab) {
    return (
      busyScope === scope &&
      shownPage !== currentPage && (
        <p className="mt-1 text-sm text-muted">
          You’re reading page {currentPage}. Finish with this note to see that page’s notes.
        </p>
      )
    );
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-[45] rounded-t-2xl border-t border-line bg-white/95 shadow-[0_-8px_32px_rgb(7_70_106/0.10)] backdrop-blur-sm lg:contents">
      {/* Narrow screens: choose which list the sheet shows, or fold it away. */}
      <div className="flex items-center gap-1 px-2 py-1 lg:hidden">
        <div role="group" aria-label="Notes to show" className="flex min-w-0 gap-1">
          {(["project", "pattern"] as const).map((scope) => {
            const pressed = !folded && tab === scope;
            const name = scope === "pattern" ? "Other notes" : (project?.name ?? "Project");
            const count =
              scope === "pattern" ? patternSection.notes.length : projectSection?.notes.length;
            return (
              <Button
                key={scope}
                variant={pressed ? "primary" : "secondary"}
                aria-pressed={pressed}
                aria-controls={scope === "pattern" ? patternColumnId : projectColumnId}
                className={`min-w-0 !px-3 text-sm ${pressed ? "underline decoration-2 underline-offset-4" : ""}`}
                onClick={() => {
                  setChosenTab(scope);
                  onSheetHiddenChange(false);
                }}
              >
                <span className="truncate">{name}</span>
                {notes.isSuccess && count !== undefined && (
                  <span className="shrink-0" aria-label={`, ${String(count)} on this page`}>
                    ({count})
                  </span>
                )}
              </Button>
            );
          })}
        </div>
        {!canEdit && (
          <Button
            variant="secondary"
            className="ml-auto shrink-0 !px-3 text-sm"
            aria-expanded={!folded}
            aria-controls={`${projectColumnId} ${patternColumnId}`}
            onClick={() => {
              onSheetHiddenChange(!sheetHidden);
            }}
          >
            {folded ? "Show notes" : "Hide notes"}
          </Button>
        )}
      </div>

      <aside
        id={projectColumnId}
        aria-label={`${project ? `${project.name} notes` : "Project notes"}, page ${pageLabel}`}
        // Distinct headings identify each panel even without their accent colours.
        className={`${narrowHidden("project")} ${columnClasses} lg:col-start-1`}
      >
        <div className="mb-2 flex items-center gap-2 border-b border-line/70 pb-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-sky" />
          <h2 className="min-w-0 text-sm font-semibold break-words">
            {project ? `${project.name} notes` : "Project notes"}
          </h2>
          <span className="ml-auto shrink-0 text-xs text-muted">Page {pageLabel}</span>
        </div>
        {project && (
          <>
            {/* Only worth a picker when the pattern is in more than one project. */}
            {projectList.length > 1 && (
              <ProjectPicker
                projects={projectList}
                selectedId={project.id}
                onSelect={(projectId) => {
                  selectProject(projectId);
                  setSizeMessage("");
                }}
              />
            )}
            <div className="mt-2 mb-2 flex flex-wrap items-center gap-2 text-sm">
              <p>
                Size: <strong>{project.size ?? "Not recorded"}</strong>
              </p>
              {online && (
                <Button
                  variant="secondary"
                  className="!min-h-9 !px-2 text-xs"
                  aria-label="Change size"
                  onClick={() => {
                    setSizeMessage("");
                    setSizeProjectId(project.id);
                  }}
                >
                  Change
                </Button>
              )}
              {sizeMessage && (
                <p role="status" className="w-full">
                  {sizeMessage}
                </p>
              )}
            </div>
          </>
        )}
        {stillOnPage("project")}
        {statusLine("project")}
        <div className="mt-2">
          {projects.isPending ? (
            <p className="text-muted">Loading projects…</p>
          ) : projects.isError ? (
            <div className="space-y-3">
              <p>We couldn’t load this pattern’s projects. {errorMessage(projects.error)}</p>
              <Button
                variant="secondary"
                disabled={projects.isRefetching}
                onClick={() => void projects.refetch()}
              >
                {projects.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : projectSection ? (
            <>
              {notes.isPending && <p className="text-muted">Loading notes…</p>}
              {notes.isError && (
                <div role="alert" className="space-y-3">
                  <p>
                    We couldn’t load the notes for page {shownPage}. {errorMessage(notes.error)}
                  </p>
                  <Button
                    variant="secondary"
                    disabled={notes.isRefetching}
                    onClick={() => void notes.refetch()}
                  >
                    {notes.isRefetching ? "Trying again…" : "Try again"}
                  </Button>
                </div>
              )}
              <NoteSectionView section={projectSection} {...sectionProps} />
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-muted">
                This pattern isn’t in a project yet. Add it to a project to write notes.
              </p>
              {online && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setAssigning(true);
                  }}
                >
                  Assign to project
                </Button>
              )}
            </div>
          )}
        </div>
        {notes.data && notes.data.total > notes.data.items.length && (
          <p className="mt-2 text-sm text-muted">
            Showing the first {notes.data.items.length} of {notes.data.total} notes on this page.
          </p>
        )}
        {!online && <p className="mt-4 text-sm text-muted">Notes are read-only while offline.</p>}
      </aside>

      <aside
        id={patternColumnId}
        aria-label={`Other notes, page ${pageLabel}`}
        className={`${narrowHidden("pattern")} ${columnClasses} lg:col-start-3`}
      >
        <div className="mb-2 flex items-center gap-2 border-b border-line/70 pb-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-coral" />
          <h2 className="text-sm font-semibold">Other notes</h2>
          <span className="ml-auto shrink-0 text-xs text-muted">Page {pageLabel}</span>
        </div>
        {stillOnPage("pattern")}
        {statusLine("pattern")}
        <div className="mt-2 space-y-2">
          {notes.isPending ? (
            <p role="status" className="text-muted">
              Loading notes…
            </p>
          ) : notes.isError ? (
            <div role="alert" className="space-y-3">
              <p>
                We couldn’t load the notes for page {shownPage}. {errorMessage(notes.error)}
              </p>
              <Button
                variant="secondary"
                disabled={notes.isRefetching}
                onClick={() => void notes.refetch()}
              >
                {notes.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : null}
          {/* Other-origin and legacy notes are readable, but creation needs a project. */}
          <NoteSectionView section={patternSection} {...sectionProps} />
        </div>
        {notes.data && notes.data.total > notes.data.items.length && (
          <p className="mt-2 text-sm text-muted">
            Showing the first {notes.data.items.length} of {notes.data.total} notes on this page.
          </p>
        )}
        {!online && <p className="mt-4 text-sm text-muted">Notes are read-only while offline.</p>}
      </aside>

      {sizeProjectId !== null && projectList.find((p) => p.id === sizeProjectId) && (
        <EditSizeDialog
          projectId={sizeProjectId}
          projectName={projectList.find((p) => p.id === sizeProjectId)?.name ?? "Project"}
          patternId={patternId}
          patternTitle={pattern.data?.title ?? "this pattern"}
          size={projectList.find((p) => p.id === sizeProjectId)?.size ?? null}
          onClose={() => {
            setSizeProjectId(null);
          }}
          onSaved={(message) => {
            setSizeProjectId(null);
            setSizeMessage(message);
          }}
        />
      )}
      {assigning && (
        <AssignProjectsDialog
          patternId={patternId}
          title={pattern.data?.title ?? "this pattern"}
          onClose={() => {
            setAssigning(false);
          }}
          onSaved={(text) => {
            setAssigning(false);
            setMessage({ pageNumber: shownPage, scope: "project", text });
            focusNext.current = { to: "message", scope: "project" };
          }}
        />
      )}
    </div>
  );
}

/** Switch which project's notes the left column shows. */
function ProjectPicker({
  projects,
  selectedId,
  onSelect,
}: {
  projects: { id: number; name: string }[];
  selectedId: number;
  onSelect: (projectId: number) => void;
}) {
  const id = useId();
  return (
    <div className="mt-2">
      <label htmlFor={id} className="block text-sm font-medium">
        Project
      </label>
      <select
        id={id}
        value={selectedId}
        onChange={(event) => {
          onSelect(Number(event.target.value));
        }}
        className={`mt-1 min-h-11 ${fieldClasses(undefined)}`}
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** One list in the notes: the pattern's own, or one project's. */
interface NoteSection {
  projectId: number | null;
  notes: Note[];
  empty: string;
  addLabel: string;
  formLabel: string;
  allowAdd: boolean;
}

/** One list of notes, with its Add button: the pattern's notes, or one project's. */
function NoteSectionView({
  section,
  loaded,
  canEdit,
  mode,
  shownPage,
  createNote,
  editNote,
  deleteNote,
  onStart,
  onFinish,
  onCancel,
  onShowPage,
  registerEditButton,
  registerAddButton,
}: {
  section: NoteSection;
  /** False while the page's notes load or after they failed: the list is not shown. */
  loaded: boolean;
  /** Edit notes is on and she is online. */
  canEdit: boolean;
  mode: Mode;
  shownPage: number;
  createNote: ReturnType<typeof useCreateNote>;
  editNote: ReturnType<typeof useEditNote>;
  deleteNote: ReturnType<typeof useDeleteNote>;
  onStart: (next: Mode) => void;
  onFinish: (projectId: number | null, text: string) => void;
  onCancel: (focus: FocusTarget) => void;
  onShowPage: (pageNumber: number) => void;
  registerEditButton: (noteId: number, button: HTMLButtonElement | null) => void;
  registerAddButton: (projectId: number | null, button: HTMLButtonElement | null) => void;
}) {
  const done = (text: string) => {
    onFinish(section.projectId, text);
  };
  return (
    <div>
      {!loaded ? null : section.notes.length === 0 ? (
        <p className="text-sm text-muted">{section.empty}</p>
      ) : (
        <ul className={canEdit ? "space-y-3" : "space-y-2"}>
          {section.notes.map((note) => (
            <li
              key={note.id}
              className={`rounded-xl border border-line/80 bg-paper/70 transition-colors hover:bg-white ${canEdit ? "p-2.5" : "px-2.5 py-2"}`}
            >
              {/* A project's own column needn't repeat its name on every note. */}
              {section.projectId === null && note.origin_project_name && (
                <p className="mb-1 text-xs font-semibold text-muted">{note.origin_project_name}</p>
              )}
              {canEdit && mode.kind === "editing" && mode.noteId === note.id ? (
                <NoteForm
                  label={`Edit note on page ${String(note.page_number)}`}
                  initialBody={note.body}
                  saveLabel="Save changes"
                  savingLabel="Saving…"
                  saving={editNote.isPending}
                  serverError={
                    editNote.isError
                      ? `The note wasn’t changed. ${errorMessage(editNote.error)}`
                      : undefined
                  }
                  onSave={(body) => {
                    editNote.mutate(
                      { noteId: note.id, body },
                      {
                        onSuccess: () => {
                          done("Note updated.");
                        },
                      },
                    );
                  }}
                  onCancel={() => {
                    onCancel({ to: "edit", noteId: note.id });
                  }}
                />
              ) : (
                <NoteItem
                  readOnly={!canEdit}
                  note={note}
                  editRef={(button) => {
                    registerEditButton(note.id, button);
                  }}
                  onEdit={() => {
                    onStart({ kind: "editing", pageNumber: shownPage, noteId: note.id });
                  }}
                  onDelete={() => {
                    onStart({ kind: "deleting", pageNumber: shownPage, noteId: note.id });
                  }}
                  onShowPage={() => {
                    onShowPage(note.page_number);
                  }}
                />
              )}
              {canEdit && mode.kind === "deleting" && mode.noteId === note.id && (
                <ConfirmPanel
                  message="Delete this note? You can’t get it back."
                  confirmLabel="Delete note"
                  pendingLabel="Deleting…"
                  isPending={deleteNote.isPending}
                  error={
                    deleteNote.isError
                      ? `The note wasn’t deleted. ${errorMessage(deleteNote.error)}`
                      : undefined
                  }
                  onConfirm={() => {
                    deleteNote.mutate(note.id, {
                      onSuccess: () => {
                        done("Note deleted.");
                      },
                    });
                  }}
                  onCancel={() => {
                    onCancel({ to: "edit", noteId: note.id });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && section.allowAdd && (
        <div className="mt-3">
          {mode.kind === "adding" && mode.projectId === section.projectId ? (
            <NoteForm
              label={section.formLabel}
              initialBody=""
              saveLabel="Save note"
              savingLabel="Saving…"
              saving={createNote.isPending}
              serverError={
                createNote.isError
                  ? `The note wasn’t saved. ${errorMessage(createNote.error)}`
                  : undefined
              }
              onSave={(body) => {
                if (section.projectId === null) return;
                createNote.mutate(
                  { pageNumber: mode.pageNumber, body, projectId: section.projectId },
                  {
                    onSuccess: () => {
                      done("Note saved.");
                    },
                  },
                );
              }}
              onCancel={() => {
                onCancel({ to: "add", projectId: section.projectId });
              }}
            />
          ) : (
            <Button
              ref={(button) => {
                registerAddButton(section.projectId, button);
              }}
              variant="secondary"
              onClick={() => {
                onStart({
                  kind: "adding",
                  pageNumber: shownPage,
                  projectId: section.projectId,
                });
              }}
            >
              {section.addLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function NoteItem({
  note,
  readOnly,
  editRef,
  onEdit,
  onDelete,
  onShowPage,
}: {
  note: Note;
  readOnly: boolean;
  editRef: (button: HTMLButtonElement | null) => void;
  onEdit: () => void;
  onDelete: () => void;
  onShowPage: () => void;
}) {
  const textId = useId();
  const showInPdfLabel = `Show in file, page ${String(note.page_number)}`;
  if (readOnly) {
    // Reading: the text and one small link back to the page, nothing to edit.
    return (
      <>
        <p id={textId} className="text-sm break-words whitespace-pre-wrap">
          {note.body}
        </p>
        {/* Reading only, so it stays while offline (backlog item 8). */}
        <button
          type="button"
          aria-label={showInPdfLabel}
          aria-describedby={textId}
          className="mt-1 min-h-8 rounded-control text-sm font-semibold text-thread underline underline-offset-4"
          onClick={onShowPage}
        >
          Show in file
        </button>
      </>
    );
  }
  return (
    <>
      {/* Her line breaks are kept; a long word wraps instead of widening the column. */}
      <p id={textId} className="break-words whitespace-pre-wrap">
        {note.body}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {/* The note's text describes each button, so a screen reader knows which note. */}
        <Button
          variant="secondary"
          className="lg:!min-h-9 lg:!px-2 lg:text-xs"
          aria-label={showInPdfLabel}
          aria-describedby={textId}
          onClick={onShowPage}
        >
          Show in file
        </Button>
        <Button
          ref={editRef}
          variant="secondary"
          className="lg:!min-h-9 lg:!px-2 lg:text-xs"
          aria-describedby={textId}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          variant="secondary"
          className="lg:!min-h-9 lg:!px-2 lg:text-xs"
          aria-describedby={textId}
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
    </>
  );
}

/** A labelled box for a note's text, used to add one and to edit one. */
function NoteForm({
  label,
  initialBody,
  saveLabel,
  savingLabel,
  saving,
  serverError,
  onSave,
  onCancel,
}: {
  label: string;
  initialBody: string;
  saveLabel: string;
  savingLabel: string;
  saving: boolean;
  serverError: string | undefined;
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(initialBody);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    textarea.current?.focus();
  }, []);

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = validateNoteBody(body);
        setError(problem);
        if (problem) {
          textarea.current?.focus();
          return;
        }
        onSave(body.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !saving) onCancel();
      }}
    >
      <div>
        <label htmlFor={id} className="block font-semibold">
          {label}
        </label>
        <textarea
          ref={textarea}
          id={id}
          rows={4}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`mt-1 block ${fieldClasses(error)}`}
        />
        {error && <FieldError id={errorId} message={error} />}
      </div>
      {serverError && <Alert>{serverError}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? savingLabel : saveLabel}
        </Button>
        <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
