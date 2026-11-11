import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { errorMessage } from "../api/client";
import { useSplitPattern } from "../api/queries";
import { openPdf } from "../lib/pdf";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

import { preview, type Method, type SplitMode } from "../lib/splitPages";

export function SplitPdfDialog({
  patternId,
  title,
  file,
  onClose,
}: {
  patternId: number;
  title: string;
  file: Blob;
  onClose: () => void;
}) {
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [method, setMethod] = useState<Method>("points");
  const [mode, setMode] = useState<SplitMode>("keep");
  const [entry, setEntry] = useState("");
  const split = useSplitPattern(patternId);

  useEffect(() => {
    const document = openPdf(file);
    let active = true;
    void document.promise
      .then((pdf) => {
        if (active) setPageCount(pdf.pageCount);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
      document.destroy();
    };
  }, [file]);

  const result = useMemo(
    () => preview(method, entry, pageCount ?? 0, mode),
    [method, entry, pageCount, mode],
  );
  const outputs = split.data?.outputs;

  return (
    <Dialog title="Split PDF" busy={split.isPending} onClose={onClose}>
      {outputs ? (
        <div className="mt-4 space-y-3">
          <p role="status">
            Created {outputs.length} independent PDF{outputs.length === 1 ? "" : "s"}.
          </p>
          {split.data?.original_replaced && (
            <p>The original is in Recently Deleted and can be restored.</p>
          )}
          <ul className="space-y-2">
            {outputs.map((output) => (
              <li key={output.id}>
                <Link
                  className="text-thread underline"
                  to={`/patterns/${String(output.id)}`}
                  onClick={onClose}
                >
                  {output.title}
                </Link>
              </li>
            ))}
          </ul>
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : (
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (pageCount === null || result.error) return;
            split.mutate({
              mode,
              ...(method === "points"
                ? { split_after: result.ranges.slice(0, -1).map((range) => range.end) }
                : { ranges: result.ranges }),
            });
          }}
        >
          <p className="text-sm text-muted">
            {pageCount === null
              ? "Reading the PDF's page count…"
              : `${String(pageCount)} pages in the original PDF.`}
          </p>
          {loadError && <p role="alert">Unable to read the PDF. Close and try again.</p>}
          <fieldset className="space-y-2">
            <legend className="font-semibold">How should we split it?</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={method === "points"}
                onChange={() => {
                  setMethod("points");
                  setEntry("");
                }}
              />
              Split after page numbers
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={method === "ranges"}
                onChange={() => {
                  setMethod("ranges");
                  setEntry("");
                }}
              />
              Select custom page ranges
            </label>
          </fieldset>
          <label className="block font-semibold" htmlFor="split-page-entry">
            {method === "points"
              ? "Split after pages (e.g., 3, 7)"
              : "Page ranges (e.g., 1-3, 6-8)"}
          </label>
          <textarea
            id="split-page-entry"
            className="min-h-11 w-full rounded-control border border-field bg-white p-3"
            rows={method === "points" ? 1 : 3}
            value={entry}
            onChange={(event) => {
              setEntry(event.target.value);
            }}
            required
          />
          <fieldset className="space-y-2">
            <legend className="font-semibold">What happens to the original?</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "keep"}
                onChange={() => {
                  setMode("keep");
                }}
              />
              Keep Original — new PDFs start unfiled
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "replace"}
                onChange={() => {
                  setMode("replace");
                }}
              />
              Replace Original — move original to Recently Deleted
            </label>
          </fieldset>
          {mode === "replace" && (
            <p className="text-sm text-muted">
              Replacement requires every page exactly once. New PDFs inherit the original's project
              sizes and materials.
            </p>
          )}
          {entry.trim() !== "" && pageCount !== null && result.error && (
            <p role="alert" className="text-sm text-danger">
              {result.error}
            </p>
          )}
          {!result.error && result.ranges.length > 0 && (
            <div aria-label="Resulting PDFs" className="rounded-xl bg-wash p-3">
              <p className="font-semibold">Preview: {result.ranges.length} new PDFs</p>
              <ul className="mt-2 list-disc pl-5 text-sm">
                {result.ranges.map((range, i) => (
                  <li key={[range.start, range.end, i].join("-")}>
                    {title} — Pages {range.start}-{range.end}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {split.isError && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(split.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={
                split.isPending ||
                pageCount === null ||
                result.error !== null ||
                entry.trim() === ""
              }
            >
              {split.isPending ? "Splitting…" : "Create split PDFs"}
            </Button>
            <Button type="button" variant="secondary" disabled={split.isPending} onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
