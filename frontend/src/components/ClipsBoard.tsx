import { useEffect, useRef, useState, type RefObject } from "react";

import { errorMessage, type Clip } from "../api/client";
import { useClips, useDeleteClip, useRenameClip } from "../api/queries";
import type { PdfDocument, PdfPage } from "../lib/pdf";
import { useInView } from "../lib/useInView";
import { validateClipTitle } from "../lib/validation";
import { Alert } from "./Alert";
import { Button } from "./Button";
import { TextField } from "./TextField";

// Draw a thumbnail once it is within one screen of being visible.
const NEAR_SCREEN = "100% 0px";
// Until its page has loaded, guess a US Letter page for the thumbnail's shape.
const LETTER = { width: 612, height: 792 };

/** The pattern's saved clips, as thumbnails, oldest first. */
export function ClipsBoard({ doc, patternId }: { doc: PdfDocument; patternId: number }) {
  const clips = useClips(patternId);

  if (clips.isPending) {
    return (
      <p role="status" className="text-muted">
        Loading clips…
      </p>
    );
  }
  if (clips.isError) {
    return (
      <div role="alert" className="space-y-3">
        <p>We couldn’t load the clips. {errorMessage(clips.error)}</p>
        <Button
          variant="secondary"
          disabled={clips.isRefetching}
          onClick={() => void clips.refetch()}
        >
          {clips.isRefetching ? "Trying again…" : "Try again"}
        </Button>
      </div>
    );
  }

  const { items, total } = clips.data;
  if (items.length === 0) {
    return (
      <section aria-labelledby="no-clips-heading" className="rounded-md bg-white p-6 shadow-sm">
        <h2 id="no-clips-heading" className="text-lg font-semibold">
          No clips yet
        </h2>
        <p className="mt-2">
          Switch to the PDF, press “Clip an area”, and drag over the part of a page you want to
          keep.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Clips">
      {total > items.length && (
        <p className="mb-3 text-sm text-muted">
          Showing the first {items.length} of {total} clips.
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((clip) => (
          <ClipCard key={clip.id} clip={clip} doc={doc} patternId={patternId} />
        ))}
      </ul>
    </section>
  );
}

const clipName = (clip: Clip) =>
  clip.title ?? `untitled clip from page ${String(clip.page_number)}`;

function ClipCard({ clip, doc, patternId }: { clip: Clip; doc: PdfDocument; patternId: number }) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  // The button to put focus back on once the card's buttons are showing again.
  const returnFocus = useRef<RefObject<HTMLButtonElement | null>>(null);
  const deleteClip = useDeleteClip(patternId);
  const name = clipName(clip);

  useEffect(() => {
    if (mode !== "view") return;
    returnFocus.current?.current?.focus();
    returnFocus.current = null;
  }, [mode]);

  function backToView(focus: RefObject<HTMLButtonElement | null>) {
    setMode("view");
    returnFocus.current = focus;
    deleteClip.reset();
  }

  return (
    <li className="flex flex-col rounded-md bg-white p-3 shadow-sm ring-1 ring-ink/10">
      <ClipThumbnail clip={clip} doc={doc} />
      {mode === "rename" ? (
        <RenameForm
          clip={clip}
          patternId={patternId}
          onDone={() => {
            backToView(renameButton);
          }}
        />
      ) : (
        <>
          <h3 className="mt-3 font-semibold break-words">{clip.title ?? "Untitled clip"}</h3>
          <p className="text-sm text-muted">Page {clip.page_number}</p>
        </>
      )}
      {mode === "view" && (
        <div className="mt-3 flex gap-2">
          <Button
            ref={renameButton}
            variant="secondary"
            className="px-3"
            aria-label={`Rename ${name}`}
            onClick={() => {
              setMode("rename");
            }}
          >
            Rename
          </Button>
          <Button
            ref={deleteButton}
            variant="secondary"
            className="px-3"
            aria-label={`Delete ${name}`}
            onClick={() => {
              setMode("delete");
            }}
          >
            Delete
          </Button>
        </div>
      )}
      {mode === "delete" && (
        <div role="group" aria-label={`Delete ${name}?`} className="mt-3 space-y-2">
          <p>Delete this clip? The PDF and your other clips stay as they are.</p>
          {deleteClip.isError && (
            <Alert>The clip wasn’t deleted. {errorMessage(deleteClip.error)}</Alert>
          )}
          <div className="flex gap-2">
            <Button
              disabled={deleteClip.isPending}
              onClick={() => {
                deleteClip.mutate(clip.id);
              }}
            >
              {deleteClip.isPending ? "Deleting…" : "Delete clip"}
            </Button>
            <Button
              variant="secondary"
              // Focus the safe choice first.
              autoFocus
              onClick={() => {
                backToView(deleteButton);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function RenameForm({
  clip,
  patternId,
  onDone,
}: {
  clip: Clip;
  patternId: number;
  onDone: () => void;
}) {
  const rename = useRenameClip(patternId);
  const [title, setTitle] = useState(clip.title ?? "");
  const [error, setError] = useState<string | undefined>();

  return (
    <form
      noValidate
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = validateClipTitle(title);
        setError(problem);
        if (problem) return;
        rename.mutate({ clipId: clip.id, title: title.trim() }, { onSuccess: onDone });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onDone();
        }
      }}
    >
      {rename.isError && <Alert>The clip wasn’t renamed. {errorMessage(rename.error)}</Alert>}
      <TextField
        label="Clip title"
        hint="Leave it blank to make it untitled."
        autoComplete="off"
        // Opening the form is asking to type, so the title box takes focus.
        autoFocus
        value={title}
        error={error}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={rename.isPending}>
          {rename.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The clipped area, drawn from the PDF each time: only the box is stored. */
function ClipThumbnail({ clip, doc }: { clip: Clip; doc: PdfDocument }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const near = useInView(canvasRef, NEAR_SCREEN);
  const [page, setPage] = useState<PdfPage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!near || page) return;
    let cancelled = false;
    doc.getPage(clip.page_number).then(
      (loaded) => {
        if (!cancelled) setPage(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [near, page, doc, clip.page_number]);

  const { x, y, width, height } = clip;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!near || !page || !canvas) return;
    const task = page.render(canvas, canvas.clientWidth, { x, y, width, height });
    task.promise.catch(() => {
      setFailed(true);
    });
    return () => {
      task.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page, x, y, width, height]);

  const shape = page ?? LETTER;
  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={0}
        height={0}
        role="img"
        aria-label={`Clip of page ${String(clip.page_number)}`}
        className="block max-h-80 w-full rounded-sm bg-white object-contain ring-1 ring-ink/10"
        style={{
          aspectRatio: `${String(shape.width * width)} / ${String(shape.height * height)}`,
        }}
      />
      {failed && (
        <p role="alert" className="absolute inset-x-2 top-2 rounded-md bg-white p-2 text-sm shadow">
          This clip couldn’t be shown.
        </p>
      )}
    </div>
  );
}
