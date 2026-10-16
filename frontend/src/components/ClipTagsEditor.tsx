import { useId, useState } from "react";

import { errorMessage, type Clip } from "../api/client";
import { useUpdateClipTags } from "../api/queries";
import { Button } from "./Button";

/** Tags describe a clip's kind, e.g. yardage or instructions. */
export function ClipTagsEditor({ clip, onDone }: { clip: Clip; onDone?: () => void }) {
  const id = useId();
  const [tags, setTags] = useState(clip.tags);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const save = useUpdateClipTags(clip.pattern_id);
  function add() {
    const tag = draft.trim();
    if (!tag) {
      setMessage("Enter a clip tag.");
      return;
    }
    if (tags.some((item) => item.toLowerCase() === tag.toLowerCase())) {
      setMessage("That clip tag is already selected.");
      return;
    }
    setTags([...tags, tag]);
    setDraft("");
    setMessage("");
  }
  return (
    <form
      aria-label="Edit clip tags"
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        // Include a typed tag even if she goes straight to Save.
        const tag = draft.trim();
        const selected =
          tag && !tags.some((item) => item.toLowerCase() === tag.toLowerCase())
            ? [...tags, tag]
            : tags;
        save.mutate(
          { clipId: clip.id, tags: selected },
          {
            onSuccess: () => {
              setTags(selected);
              setDraft("");
              onDone?.();
            },
          },
        );
      }}
    >
      <label htmlFor={id} className="block font-medium">
        Clip tag
      </label>
      <p id={`${id}-hint`} className="text-sm text-muted">
        Use a kind such as yardage, sizing or instructions.
      </p>
      <input
        id={id}
        value={draft}
        disabled={save.isPending}
        aria-describedby={`${id}-hint${message ? ` ${id}-error` : ""}`}
        aria-invalid={message ? true : undefined}
        className="min-h-11 w-full rounded-md border border-ink/30 bg-white px-3"
        onChange={(event) => {
          setDraft(event.target.value);
          setMessage("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          }
        }}
      />
      <Button type="button" variant="secondary" disabled={save.isPending} onClick={add}>
        Add clip tag
      </Button>
      {message && (
        <p id={`${id}-error`} role="alert">
          {message}
        </p>
      )}
      <ul aria-label="Selected clip tags" className="flex flex-wrap gap-2">
        {tags.map((tag) => (
          <li key={tag}>
            <Button
              type="button"
              variant="secondary"
              disabled={save.isPending}
              aria-label={`Remove clip tag ${tag}`}
              onClick={() => {
                setTags(tags.filter((item) => item !== tag));
              }}
            >
              {tag} ×
            </Button>
          </li>
        ))}
      </ul>
      {save.isError && <p role="alert">Tags weren’t saved. {errorMessage(save.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={save.isPending}>{save.isPending ? "Saving…" : "Save clip tags"}</Button>
        {onDone && (
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
      {save.isSuccess && !onDone && <p role="status">Clip tags saved.</p>}
    </form>
  );
}
