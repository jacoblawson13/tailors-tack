import { useEffect, useId, useRef, useState } from "react";

import { errorMessage, type Note } from "../api/client";
import { useCreateNote, useDeleteNote, useEditNote, useNotes } from "../api/queries";
import { validateNoteBody } from "../lib/validation";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { ConfirmPanel } from "./ConfirmPanel";
import { FieldError, fieldClasses } from "./TextField";

/** What she is doing in the sidebar. Every step but browsing belongs to one page. */
type Mode =
  | { kind: "browsing" }
  | { kind: "adding"; pageNumber: number }
  | { kind: "editing"; pageNumber: number; noteId: number }
  | { kind: "deleting"; pageNumber: number; noteId: number };

/** What to focus when a step ends. */
type FocusTarget = { to: "add" } | { to: "edit"; noteId: number } | { to: "message" };

/**
 * Typed notes for the page she is reading, beside the PDF (product owner: notes live
 * in a sidebar, not on the page). While she writes, edits or deletes a note, the
 * sidebar stays on that note's page even if she scrolls on, so the list never
 * changes under her.
 */
export function NotesSidebar({
  patternId,
  currentPage,
  className = "",
}: {
  patternId: number;
  currentPage: number;
  className?: string;
}) {
  const online = useOnlineStatus();
  const headingId = useId();
  const [mode, setMode] = useState<Mode>({ kind: "browsing" });
  const [message, setMessage] = useState<{ pageNumber: number; text: string } | null>(null);
  // Where focus goes once the change she just made has rendered.
  const focusNext = useRef<FocusTarget | null>(null);
  const shownPage = mode.kind === "browsing" ? currentPage : mode.pageNumber;

  const notes = useNotes(patternId, shownPage);
  const createNote = useCreateNote(patternId);
  const editNote = useEditNote(patternId);
  const deleteNote = useDeleteNote(patternId);

  const addButton = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<number, HTMLButtonElement>());
  const messageRef = useRef<HTMLParagraphElement>(null);

  // After every render: the button or message to focus only exists once it has rendered.
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target.to === "add") addButton.current?.focus();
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

      <div className="mt-3">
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
        ) : notes.data.items.length === 0 ? (
          <p className="text-muted">No notes on this page yet.</p>
        ) : (
          <>
            <ul className="space-y-3">
              {notes.data.items.map((note) => (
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
                              finish("Note updated.");
                            },
                          },
                        );
                      }}
                      onCancel={() => {
                        cancel({ to: "edit", noteId: note.id });
                      }}
                    />
                  ) : (
                    <NoteItem
                      readOnly={!online}
                      note={note}
                      editRef={(button) => {
                        if (button) editButtons.current.set(note.id, button);
                        else editButtons.current.delete(note.id);
                      }}
                      onEdit={() => {
                        start({ kind: "editing", pageNumber: shownPage, noteId: note.id });
                      }}
                      onDelete={() => {
                        start({ kind: "deleting", pageNumber: shownPage, noteId: note.id });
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
                            finish("Note deleted.");
                          },
                        });
                      }}
                      onCancel={() => {
                        cancel({ to: "edit", noteId: note.id });
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
            {notes.data.total > notes.data.items.length && (
              <p className="mt-2 text-sm text-muted">
                Showing the first {notes.data.items.length} of {notes.data.total} notes on this
                page.
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-4">
        {!online ? (
          <p className="text-sm text-muted">Notes are read-only while offline.</p>
        ) : mode.kind === "adding" ? (
          <NoteForm
            label={`New note for page ${String(mode.pageNumber)}`}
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
                { pageNumber: mode.pageNumber, body },
                {
                  onSuccess: () => {
                    finish("Note saved.");
                  },
                },
              );
            }}
            onCancel={() => {
              cancel({ to: "add" });
            }}
          />
        ) : (
          <Button
            ref={addButton}
            variant="secondary"
            onClick={() => {
              start({ kind: "adding", pageNumber: shownPage });
            }}
          >
            Add a note
          </Button>
        )}
      </div>
    </aside>
  );
}

function NoteItem({
  note,
  readOnly,
  editRef,
  onEdit,
  onDelete,
}: {
  note: Note;
  readOnly: boolean;
  editRef: (button: HTMLButtonElement | null) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const textId = useId();
  return (
    <>
      {/* Her line breaks are kept; a long word wraps instead of widening the sidebar. */}
      <p id={textId} className="break-words whitespace-pre-wrap">
        {note.body}
      </p>
      {!readOnly && (
        <div className="mt-2 flex flex-wrap gap-2">
          {/* The note's text describes each button, so a screen reader knows which note. */}
          <Button ref={editRef} variant="secondary" aria-describedby={textId} onClick={onEdit}>
            Edit
          </Button>
          <Button variant="secondary" aria-describedby={textId} onClick={onDelete}>
            Delete
          </Button>
        </div>
      )}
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
