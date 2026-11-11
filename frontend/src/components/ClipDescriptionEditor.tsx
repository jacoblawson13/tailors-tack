import { useEffect, useId, useState } from "react";

import { errorMessage, type Clip } from "../api/client";
import { useUpdateClipDescription } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { Button } from "./Button";

/** The same autosaving editor in List View and Whiteboard. */
export function ClipDescriptionEditor({ clip, patternId }: { clip: Clip; patternId: number }) {
  const id = useId();
  const online = useOnlineStatus();
  const update = useUpdateClipDescription(patternId);
  const { mutate, isPending, isError } = update;
  const [draft, setDraft] = useState(clip.description);
  const [saved, setSaved] = useState(clip.description);
  const dirty = draft !== saved;

  useEffect(() => {
    if (!online || !dirty || isPending || isError) return;

    const timer = window.setTimeout(() => {
      mutate(
        { clipId: clip.id, description: draft },
        {
          onSuccess: (result) => {
            setSaved(result.description);
          },
        },
      );
    }, 500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [clip.id, dirty, draft, online, isPending, isError, mutate]);

  const status = !online
    ? "Descriptions are read-only while offline."
    : update.isPending
      ? "Saving description…"
      : update.isError
        ? `Description not saved. ${errorMessage(update.error)}`
        : dirty
          ? "Unsaved changes…"
          : "Description saved.";

  return (
    <div className="mt-3 space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        Clip description
      </label>
      <textarea
        id={id}
        rows={3}
        value={draft}
        disabled={!online}
        placeholder="Add a description…"
        className="w-full resize-y rounded-control border border-line bg-white px-3 py-2 text-base text-ink"
        onChange={(event) => {
          setDraft(event.target.value);
          if (update.isError) update.reset();
        }}
        onBlur={() => {
          if (online && dirty && !update.isPending && !update.isError) {
            update.mutate(
              { clipId: clip.id, description: draft },
              {
                onSuccess: (result) => {
                  setSaved(result.description);
                },
              },
            );
          }
        }}
        aria-describedby={`${id}-status`}
      />
      <p id={`${id}-status`} role="status" className="text-sm text-muted">
        {status}
      </p>
      {update.isError && online && (
        <Button
          variant="secondary"
          onClick={() => {
            update.reset();
          }}
        >
          Retry description save
        </Button>
      )}
    </div>
  );
}
