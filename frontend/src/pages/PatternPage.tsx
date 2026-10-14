import { useState } from "react";
import { Link, useParams } from "react-router";

import { ApiError, errorMessage, type Pattern as PatternData } from "../api/client";
import { useDesignerTags, usePattern, usePatternFile, useUpdateDesignerTags } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { DesignerTagsField } from "../components/DesignerTagsField";
import { PdfViewer } from "../components/PdfViewer";

function readId(raw: string | undefined): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id >= 1 ? id : null;
}

const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

export function PatternPage() {
  const id = readId(useParams().patternId);
  // Keyed by id, so moving to another pattern starts with a clean slate.
  return id === null ? <PatternNotFound /> : <Pattern key={id} id={id} />;
}

function Pattern({ id }: { id: number }) {
  const pattern = usePattern(id);

  if (isNotFound(pattern.error)) return <PatternNotFound />;

  if (pattern.isPending) {
    return (
      <p role="status" className="text-muted">
        Loading the pattern…
      </p>
    );
  }
  if (pattern.isError) {
    return (
      <LoadError
        message={`We couldn’t load this pattern. ${errorMessage(pattern.error)}`}
        retrying={pattern.isRefetching}
        onRetry={() => void pattern.refetch()}
      />
    );
  }

  return <PatternDetail key={id} pattern={pattern.data} />;
}

function PatternDetail({ pattern }: { pattern: PatternData }) {
  const file = usePatternFile(pattern.id);
  const updateTags = useUpdateDesignerTags(pattern.id);
  const savedTags = useDesignerTags();
  const [designerTags, setDesignerTags] = useState(() => [...pattern.designer_tags]);
  const [saved, setSaved] = useState(false);

  if (isNotFound(file.error)) return <PatternNotFound />;

  return (
    <article aria-labelledby="pattern-heading">
      <Link to="/patterns" className="inline-flex min-h-11 items-center text-thread underline">
        <span aria-hidden="true">←&nbsp;</span>My patterns
      </Link>
      <h1 id="pattern-heading" className="mt-2 text-2xl font-semibold">
        {pattern.title}
      </h1>
      <p className="text-muted">
        {pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
      </p>

      <section aria-label="Edit Designer Tags" className="mt-5 max-w-2xl space-y-3">
        <DesignerTagsField
          value={designerTags}
          savedTags={savedTags.data?.items.map(({ tag }) => tag)}
          disabled={updateTags.isPending}
          onChange={(tags) => {
            setDesignerTags(tags);
            setSaved(false);
            updateTags.reset();
          }}
        />
        {savedTags.isError && (
          <Alert>
            <span>We couldn’t load your saved Designer Tags. {errorMessage(savedTags.error)}</span>{" "}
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
        {updateTags.isError && <Alert>{errorMessage(updateTags.error)}</Alert>}
        {saved && (
          <p role="status" className="text-sm">
            Designer Tags saved.
          </p>
        )}
        <Button
          type="button"
          disabled={updateTags.isPending}
          onClick={() => {
            updateTags.mutate(designerTags, {
              onSuccess: () => {
                setSaved(true);
              },
            });
          }}
        >
          {updateTags.isPending ? "Saving…" : "Save Designer Tags"}
        </Button>
      </section>

      <div className="mt-6">
        {file.isPending ? (
          <p role="status" className="text-muted">
            Downloading the PDF…
          </p>
        ) : file.isError ? (
          <LoadError
            message={`We couldn’t download the PDF. ${errorMessage(file.error)}`}
            retrying={file.isRefetching}
            onRetry={() => void file.refetch()}
          />
        ) : (
          <PdfViewer file={file.data} patternId={pattern.id} />
        )}
      </div>
    </article>
  );
}

function LoadError({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="space-y-3">
      <p>{message}</p>
      <Button variant="secondary" disabled={retrying} onClick={onRetry}>
        {retrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
}

function PatternNotFound() {
  return (
    <section aria-labelledby="not-found-heading">
      <h1 id="not-found-heading" className="text-2xl font-semibold">
        Pattern not found
      </h1>
      <p className="mt-2">This pattern isn’t in your library.</p>
      <Link to="/patterns" className="mt-4 inline-block text-thread underline">
        Back to my patterns
      </Link>
    </section>
  );
}
