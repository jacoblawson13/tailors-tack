import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { errorMessage, type PatternFolder } from "../api/client";
import {
  useDeleteFolder,
  useGroupIntoFolder,
  useRenameFolder,
  useUngroupFolder,
} from "../api/patternFolders";
import { validateFolderName } from "../lib/validation";
import { ActionMenu, MenuButton, useActionMenu, type MenuItem } from "./ActionMenu";
import { Alert } from "./Alert";
import { BulkProjectsDialog, type ChosenFile } from "./BulkProjectsDialog";
import { Button } from "./Button";
import { ConfirmPanel } from "./ConfirmPanel";
import { Dialog } from "./Dialog";
import { KindBadge } from "./KindBadge";
import { PatternFolderField, type FolderChoice } from "./PatternFolderField";
import { PatternFolderPreview } from "./PatternFolderPreview";
import { TextField } from "./TextField";

export const filesCount = (n: number) => `${String(n)} ${n === 1 ? "file" : "files"}`;

/** A pattern folder in the Pattern Library: open it, or use its ⋯ menu. */
export function PatternFolderCard({
  folder,
  onDone,
}: {
  folder: PatternFolder;
  /** Called with a sentence saying what a menu action did. */
  onDone: (message: string) => void;
}) {
  const menu = useActionMenu();
  const actions = useFolderActions(folder, onDone);
  const to = `/patterns?folder=${String(folder.id)}`;
  return (
    <li
      className="group min-w-0 rounded-2xl border border-sky/40 bg-white p-4 shadow-[0_3px_15px_rgb(7_70_106/0.05)] transition-all hover:-translate-y-0.5 hover:border-sky hover:shadow-[0_8px_24px_rgb(7_70_106/0.10)] focus-within:border-thread"
      onContextMenu={(event) => {
        event.preventDefault();
        menu.openAt(event.clientX, event.clientY);
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Link to={to} tabIndex={-1} aria-hidden="true">
            <PatternFolderPreview coverId={folder.cover_pattern_id} />
          </Link>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold break-words">
              <Link
                to={to}
                className="text-ink underline decoration-transparent underline-offset-4 transition-colors hover:text-thread hover:decoration-thread focus-visible:decoration-thread"
              >
                {folder.name}
              </Link>
            </h3>
            <p className="text-sm text-muted">Pattern folder · {filesCount(folder.file_count)}</p>
            {folder.kinds.length > 0 && (
              <p className="mt-1 flex flex-wrap gap-1">
                {folder.kinds.map((kind) => (
                  <KindBadge key={kind} kind={kind} />
                ))}
              </p>
            )}
          </div>
        </div>
        {!actions.confirming && <MenuButton menu={menu} label={`More for ${folder.name}`} />}
        {menu.open && <ActionMenu menu={menu} label={folder.name} items={actions.items} />}
      </div>
      {actions.panel}
    </li>
  );
}

/**
 * What can be done to a folder, from its card or from inside it: rename it, add it
 * to projects, ungroup it (files stay) or delete it (files go to Recently Deleted).
 * `items` go in a ⋯ menu; `panel` shows the dialog or question they open.
 */
export function useFolderActions(
  folder: PatternFolder,
  onDone: (message: string) => void,
  { afterRemoved }: { afterRemoved?: () => void } = {},
) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<"rename" | "projects" | "ungroup" | "delete" | null>(null);
  const ungroup = useUngroupFolder();
  const remove = useDeleteFolder();
  const close = () => {
    setOpen(null);
    ungroup.reset();
    remove.reset();
  };

  const items: MenuItem[] = [
    { label: "Open", onSelect: () => void navigate(`/patterns?folder=${String(folder.id)}`) },
    {
      label: "Rename…",
      onSelect: () => {
        setOpen("rename");
      },
    },
    {
      label: "Add to projects…",
      onSelect: () => {
        setOpen("projects");
      },
    },
    {
      label: "Ungroup…",
      onSelect: () => {
        setOpen("ungroup");
      },
    },
    {
      label: "Delete…",
      onSelect: () => {
        setOpen("delete");
      },
    },
  ];

  let panel: ReactNode = null;
  if (open === "rename") {
    panel = (
      <RenameFolderDialog
        folder={folder}
        onClose={close}
        onSaved={(name) => {
          close();
          onDone(`Renamed the pattern folder to “${name}”.`);
        }}
      />
    );
  } else if (open === "projects") {
    panel = (
      <BulkProjectsDialog
        files={[]}
        folder={folder}
        onClose={close}
        onSaved={(message) => {
          close();
          onDone(message);
        }}
      />
    );
  } else if (open === "ungroup") {
    panel = (
      <div className="mt-3">
        <ConfirmPanel
          message={`Ungroup “${folder.name}”? Its ${filesCount(folder.file_count)} stay in your library, each on its own, and stay in their projects.`}
          confirmLabel="Ungroup"
          pendingLabel="Ungrouping…"
          isPending={ungroup.isPending}
          error={ungroup.isError ? errorMessage(ungroup.error) : undefined}
          onConfirm={() => {
            // Awaited, not a mutate callback: the card leaves the list as soon as
            // the library refreshes, and the message must still show.
            void ungroup.mutateAsync(folder.id).then(
              () => {
                close();
                onDone(`Ungrouped “${folder.name}”. Its files are each on their own now.`);
                afterRemoved?.();
              },
              () => undefined,
            );
          }}
          onCancel={close}
        />
      </div>
    );
  } else if (open === "delete") {
    panel = (
      <div className="mt-3">
        <ConfirmPanel
          message={`Move “${folder.name}” and its ${filesCount(folder.file_count)} to Recently Deleted? Their clips go with them. You can restore each file for 30 days, and it goes back into this folder.`}
          confirmLabel="Delete folder and files"
          pendingLabel="Deleting…"
          isPending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => {
            void remove.mutateAsync(folder.id).then(
              (result) => {
                close();
                onDone(
                  `Moved “${folder.name}” and its ${filesCount(result.deleted_titles.length)} to Recently Deleted.`,
                );
                afterRemoved?.();
              },
              () => undefined,
            );
          }}
          onCancel={close}
        />
      </div>
    );
  }
  return { items, panel, confirming: open === "ungroup" || open === "delete" };
}

function RenameFolderDialog({
  folder,
  onClose,
  onSaved,
}: {
  folder: PatternFolder;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const rename = useRenameFolder();
  const [name, setName] = useState(folder.name);
  const [error, setError] = useState<string>();
  return (
    <Dialog title={`Rename “${folder.name}”`} onClose={onClose} busy={rename.isPending}>
      <form
        noValidate
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = validateFolderName(name);
          setError(problem);
          if (problem) return;
          rename.mutate(
            { folderId: folder.id, name: name.trim() },
            {
              onSuccess: (saved) => {
                onSaved(saved.name);
              },
              onError: (failure) => {
                setError(errorMessage(failure));
              },
            },
          );
        }}
      >
        <TextField
          label="Pattern folder name"
          name="folderName"
          value={name}
          error={error}
          disabled={rename.isPending}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={rename.isPending}>
            {rename.isPending ? "Saving…" : "Save"}
          </Button>
          <Button type="button" variant="secondary" disabled={rename.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Put chosen files into a pattern folder: a new one she names, or one she has.
 * A file already in another folder moves out of it.
 */
export function GroupIntoFolderDialog({
  files,
  onClose,
  onSaved,
}: {
  files: readonly ChosenFile[];
  onClose: () => void;
  /** Called with a sentence saying what happened. */
  onSaved: (message: string) => void;
}) {
  const group = useGroupIntoFolder();
  const [choice, setChoice] = useState<FolderChoice>({ mode: "new", name: "" });
  const [error, setError] = useState<string>();
  const what = files.length === 1 ? `“${files[0]?.title ?? ""}”` : filesCount(files.length);
  return (
    <Dialog
      title={
        files.length === 1
          ? `Move ${what} to a pattern folder`
          : `Group ${what} into a pattern folder`
      }
      onClose={onClose}
      busy={group.isPending}
    >
      <form
        noValidate
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const problem =
            choice.mode === "new"
              ? validateFolderName(choice.name)
              : choice.mode === "existing" && choice.id === null
                ? "Choose a pattern folder."
                : undefined;
          setError(problem);
          if (problem || choice.mode === "none") return;
          group.mutate(
            {
              patternIds: files.map((f) => f.id),
              folder:
                choice.mode === "new" ? { newName: choice.name.trim() } : { id: choice.id ?? 0 },
            },
            {
              onSuccess: (folder) => {
                onSaved(`Put ${what} in the “${folder.name}” pattern folder.`);
              },
            },
          );
        }}
      >
        <PatternFolderField
          value={choice}
          error={error}
          disabled={group.isPending}
          allowNone={false}
          legend="Which pattern folder?"
          onChange={setChoice}
        />
        {group.isError && <Alert>{errorMessage(group.error)}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={group.isPending}>
            {group.isPending ? "Saving…" : "Save"}
          </Button>
          <Button type="button" variant="secondary" disabled={group.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
