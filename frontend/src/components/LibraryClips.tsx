import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { errorMessage, type Clip } from "../api/client";
import { useLibraryClips, usePattern } from "../api/queries";
import { readReturningToClip, type CameFromLibrary } from "../lib/clipReturn";
import { Button } from "./Button";
import { ClipThumbnail } from "./ClipThumbnail";
import { ClipTagsEditor } from "./ClipTagsEditor";
import { Pagination } from "./Pagination";

export function LibraryClips({ page, q, tag }: { page: number; q: string; tag: string }) {
  const clips = useLibraryClips(page, q, tag);
  if (clips.isPending) return <p role="status">Loading clips across your library…</p>;
  if (clips.isError)
    return (
      <div role="alert">
        <p>We couldn’t load your clips. {errorMessage(clips.error)}</p>
        <Button
          variant="secondary"
          disabled={clips.isRefetching}
          onClick={() => {
            void clips.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  return (
    <section aria-label="Clips across all patterns">
      <p className="text-muted">
        {clips.data.total} {clips.data.total === 1 ? "clip" : "clips"} across your library
      </p>
      {clips.data.total === 0 && (
        <p className="mt-4">
          {q || tag
            ? "No matching clips. Try another search or clip tag."
            : "No clips yet. Open a pattern and clip an area to get started."}
        </p>
      )}
      {clips.data.total > 0 && clips.data.items.length === 0 && (
        <p>No clips on this page. Return to the first page.</p>
      )}
      <ul className="mt-3 grid gap-4 sm:grid-cols-2">
        {clips.data.items.map((clip) => (
          <LibraryClip key={clip.id} clip={clip} />
        ))}
      </ul>
      <Pagination path="/patterns" page={page} total={clips.data.total} />
    </section>
  );
}

function LibraryClip({ clip }: { clip: Clip }) {
  const pattern = usePattern(clip.pattern_id);
  const navigate = useNavigate();
  const location = useLocation();
  const showButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const returning = readReturningToClip(location.state) === clip.id;
  const here = `${location.pathname}${location.search}`;

  // Back from the PDF with "Back to clips": this card comes into view with focus on the
  // button she pressed. The state is then dropped, so a later search or a reload does
  // not pull focus here again.
  useEffect(() => {
    if (!returning) return;
    showButton.current?.scrollIntoView({ block: "center" });
    showButton.current?.focus({ preventScroll: true });
    void navigate(here, { replace: true, state: null });
  }, [returning, here, navigate]);
  return (
    <li className="rounded-lg border border-ink/20 bg-white p-4">
      <ClipThumbnail clip={clip} />
      <h2 className="text-lg font-semibold">{clip.title ?? "Untitled clip"}</h2>
      <p className="mt-1">
        From{" "}
        <Link
          className="text-thread underline"
          to={`/patterns/${String(clip.pattern_id)}?view=clips`}
        >
          {pattern.data?.title ?? "Open pattern"}
        </Link>{" "}
        · Page {clip.page_number}
      </p>
      {pattern.data?.designer && <p className="text-sm text-muted">by {pattern.data.designer}</p>}
      <p className="mt-2">Clip tags: {clip.tags.length ? clip.tags.join(", ") : "None"}</p>
      {/* The pattern's PDF, at this clip's page with the clip outlined (backlog item 8). */}
      <Button
        ref={showButton}
        className="mt-3 mr-2"
        aria-label={`Show in PDF, ${clip.title ?? "Untitled clip"}, page ${String(clip.page_number)}`}
        onClick={() => {
          const target = new URLSearchParams({
            page: String(clip.page_number),
            clip: String(clip.id),
          });
          // So the pattern can offer "Back to clips" to these same results.
          const state: CameFromLibrary = { backToClips: { from: here, clipId: clip.id } };
          void navigate(`/patterns/${String(clip.pattern_id)}?${target.toString()}`, { state });
        }}
      >
        Show in PDF
      </Button>
      {editing ? (
        <ClipTagsEditor
          clip={clip}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => {
            setEditing(true);
          }}
        >
          Edit clip tags
        </Button>
      )}
    </li>
  );
}
