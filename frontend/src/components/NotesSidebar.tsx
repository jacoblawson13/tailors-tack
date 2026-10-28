import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Note } from "../api/client";
import { useCreateNote, useDeleteNote, useEditNote, useNotes, useProjects } from "../api/queries";
import { validateNoteBody } from "../lib/validation";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { useSelectedProjectId } from "../lib/useSelectedProject";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { ConfirmPanel } from "./ConfirmPanel";
import { FieldError, fieldClasses } from "./TextField";

/** What she is doing in the sidebar. Every step but browsing belongs to one page. */
type Mode =
  | { kind: "browsing" }
  | { kind: "adding"; pageNumber: number; projectId: number | null }
  | { kind: "editing"; pageNumber: number; noteId: number }
  | { kind: "deleting"; pageNumber: number; noteId: number };

/** What to focus when a step ends. */
type FocusTarget =
  { to: "add"; projectId: number | null } | { to: "edit"; noteId: number } | { to: "message" };

/** Add buttons are keyed by scope: the pattern's own notes, or one project's. */
const scopeKey = (projectId: number | null) => (projectId === null ? "pattern" : projectId);

/**
 * Typed notes for the page she is reading, beside the PDF (product owner: notes live
 * in a sidebar, not on the page). While she writes, edits or deletes a note, the
 * sidebar stays on that note's page even if she scrolls on, so the list never
 * changes under her.
 *
 * A note is about the pattern, or about one project (backlog item 7). With no
 * project chosen she sees the pattern's notes. With one chosen (`?project=`) she
 * sees the pattern's notes and that project's, in separate lists; another
 * project's notes are never shown as this one's.
 */
export function NotesSidebar({
  patternId,
  currentPage,
  onShowPage,
  className = "",
}: {
  patternId: number;
  currentPage: number;
  /** Bring a note's page into view in the PDF (backlog item 8). */
  onShowPage: (pageNumber: number) => void;
  className?: string;
}) {
  const online = useOnlineStatus();
  const headingId = useId();
  const [mode, setMode] = useState<Mode>({ kind: "browsing" });
  const [message, setMessage] = useState<{ pageNumber: number; text: string } | null>(null);
  // Where focus goes once the change she just made has rendered.
  const focusNext = useRef<FocusTarget | null>(null);
  const shownPage = mode.kind === "browsing" ? currentPage : mode.pageNumber;

  const [selectedProjectId] = useSelectedProjectId();
  const projects = useProjects(patternId);
  const project = projects.data?.items.find((p) => p.id === selectedProjectId) ?? null;

  const notes = useNotes(patternId, shownPage);
  const createNote = useCreateNote(patternId);
  const editNote = useEditNote(patternId);
  const deleteNote = useDeleteNote(patternId);

  const addButtons = useRef(new Map<string | number, HTMLButtonElement>());
  const editButtons = useRef(new Map<number, HTMLButtonElement>());
  const messageRef = useRef<HTMLParagraphElement>(null);

  // After every render: the button or message to focus only exists once it has rendered.
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target.to === "add") addButtons.current.get(scopeKey(target.projectId))?.focus();
    if (target.to === "edit") editButtons.current.get(target.noteId)?.focus();
    if (target.to === "message") messageRef.current?.focus();
  });

  function start(next: Mode) {
    createNote.reset();
    editNote.reset();
    deleteNote.reset();
    setMessage(null);
    setMode(next);
  }

  function finish(text: string) {
    setMessage({ pageNumber: shownPage, text });
    focusNext.current = { to: "message" };
    setMode({ kind: "browsing" });
  }

  function cancel(focus: FocusTarget) {
    focusNext.current = focus;
    setMode({ kind: "browsing" });
  }

  function registerEditButton(noteId: number, button: HTMLButtonElement | null) {
    if (button) editButtons.current.set(noteId, button);
    else editButtons.current.delete(noteId);
  }

  function registerAddButton(projectId: number | null, button: HTMLButtonElement | null) {
    if (button) addButtons.current.set(scopeKey(projectId), button);
    else addButtons.current.delete(scopeKey(projectId));
  }

  const items = notes.data?.items ?? [];
  const pageLabel = String(shownPage);
  // The lists the sidebar shows. Without a project: the pattern's notes, as before
  // projects existed. With one: the pattern's notes, then that project's.
  const sections: NoteSection[] = project
    ? [
        {
          projectId: null,
          name: `Pattern notes for page ${pageLabel}`,
          heading: "Pattern notes",
          description: "For every time you make this pattern.",
          notes: items.filter((note) => note.project_id === null),
          empty: "No pattern notes on this page yet.",
          addLabel: "Add a pattern note",
          formLabel: `New pattern note for page ${pageLabel}`,
        },
        {
          projectId: project.id,
          name: `${project.name} notes for page ${pageLabel}`,
          heading: project.name,
          description: "Only for this project.",
          notes: items.filter((note) => note.project_id === project.id),
          empty: "No notes for this project on this page yet.",
          addLabel: `Add a note for ${project.name}`,
          formLabel: `New note for ${project.name}, page ${pageLabel}`,
        },
      ]
    : [
        {
          projectId: null,
          name: null,
          heading: null,
          description: null,
          notes: items.filter((note) => note.project_id === null),
          empty: "No notes on this page yet.",
          addLabel: "Add a note",
          formLabel: `New note for page ${pageLabel}`,
        },
      ];
  const shownCount = sections.reduce((count, section) => count + section.notes.length, 0);
  const otherProjectsCount = items.length - shownCount;

  return (
    <aside aria-labelledby={headingId} className={className}>
      <h2 id={headingId} className="text-lg font-semibold">
        Notes for page {shownPage}
      </h2>
      {shownPage !== currentPage && (
        <p className="mt-1 text-sm text-muted">
          You’re reading page {currentPage}. Finish with this note to see that page’s notes.
        </p>
      )}
      <p
        ref={messageRef}
        role="status"
        tabIndex={-1}
        className="mt-2 text-sm font-medium empty:hidden"
      >
        {message?.pageNumber === shownPage ? message.text : ""}
      </p>

      <div className="mt-3 space-y-5">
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
        {/* Add stays available while a page's notes load, as before projects existed. */}
        {sections.map((section) => (
          <NoteSectionView
            key={scopeKey(section.projectId)}
            section={section}
            loaded={notes.isSuccess}
            online={online}
            mode={mode}
            shownPage={shownPage}
            createNote={createNote}
            editNote={editNote}
            deleteNote={deleteNote}
            onStart={start}
            onFinish={finish}
            onCancel={cancel}
            onShowPage={onShowPage}
            registerEditButton={registerEditButton}
            registerAddButton={registerAddButton}
          />
        ))}
      </div>
      {notes.data && otherProjectsCount > 0 && (
        <p className="mt-3 text-sm text-muted">
          {otherProjectsCount === 1
            ? `1 more note on this page belongs to ${project ? "another project" : "a project"}.`
            : `${String(otherProjectsCount)} more notes on this page belong to ${project ? "other projects" : "projects"}.`}{" "}
          Choose a project under Projects to see its notes.
        </p>
      )}
      {notes.data && notes.data.total > notes.data.items.length && (
        <p className="mt-2 text-sm text-muted">
          Showing the first {notes.data.items.length} of {notes.data.total} notes on this page.
        </p>
      )}
      {!online && <p className="mt-4 text-sm text-muted">Notes are read-only while offline.</p>}
    </aside>
  );
}

/** One list in the sidebar: the pattern's notes, or one project's. */
interface NoteSection {
  projectId: number | null;
  /** The section's accessible name, or null when it is the only list. */
  name: string | null;
  heading: string | null;
  description: string | null;
  notes: Note[];
  empty: string;
  addLabel: string;
  formLabel: string;
}

/** One list of notes, with its Add button: the pattern's notes, or one project's. */
function NoteSectionView({
  section,
  loaded,
  online,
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
  online: boolean;
  mode: Mode;
  shownPage: number;
  createNote: ReturnType<typeof useCreateNote>;
  editNote: ReturnType<typeof useEditNote>;
  deleteNote: ReturnType<typeof useDeleteNote>;
  onStart: (next: Mode) => void;
  onFinish: (text: string) => void;
  onCancel: (focus: FocusTarget) => void;
  onShowPage: (pageNumber: number) => void;
  registerEditButton: (noteId: number, button: HTMLButtonElement | null) => void;
  registerAddButton: (projectId: number | null, button: HTMLButtonElement | null) => void;
}) {
  return (
    <section key={scopeKey(section.projectId)} aria-label={section.name ?? undefined}>
      {section.heading && (
        <>
          <h3 className="font-semibold break-words">
            {section.projectId !== null && <span className="sr-only">Project: </span>}
            {section.heading}
          </h3>
          <p className="mb-2 text-sm text-muted">{section.description}</p>
        </>
      )}
      {!loaded ? null : section.notes.length === 0 ? (
        <p className="text-muted">{section.empty}</p>
      ) : (
        <ul className="space-y-3">
          {section.notes.map((note) => (
            <li key={note.id} className="rounded-md border border-ink/20 bg-white p-3">
              {online && mode.kind === "editing" && mode.noteId === note.id ? (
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
                          onFinish("Note updated.");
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
                  readOnly={!online}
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
              {online && mode.kind === "deleting" && mode.noteId === note.id && (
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
                        onFinish("Note deleted.");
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
      {online && (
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
                createNote.mutate(
                  { pageNumber: mode.pageNumber, body, projectId: section.projectId },
                  {
                    onSuccess: () => {
                      onFinish("Note saved.");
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
    </section>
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
  return (
    <>
      {/* Her line breaks are kept; a long word wraps instead of widening the sidebar. */}
      <p id={textId} className="break-words whitespace-pre-wrap">
        {note.body}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {/* The note's text describes each button, so a screen reader knows which note. */}
        {/* Reading only, so it stays while offline (backlog item 8). */}
        <Button
          variant="secondary"
          aria-label={`Show in PDF, page ${String(note.page_number)}`}
          aria-describedby={textId}
          onClick={onShowPage}
        >
          Show in PDF
        </Button>
        {!readOnly && (
          <>
            <Button ref={editRef} variant="secondary" aria-describedby={textId} onClick={onEdit}>
              Edit
            </Button>
            <Button variant="secondary" aria-describedby={textId} onClick={onDelete}>
              Delete
            </Button>
          </>
        )}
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
