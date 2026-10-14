import { Link, useParams } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { usePattern, usePatternFile } from "../api/queries";
import { Button } from "../components/Button";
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
  const file = usePatternFile(id);

  // Another user's pattern answers 404 too, exactly like one that never existed.
  if (isNotFound(pattern.error) || isNotFound(file.error)) return <PatternNotFound />;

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

  return (
    <article aria-labelledby="pattern-heading">
      <Link to="/patterns" className="inline-flex min-h-11 items-center text-thread underline">
        <span aria-hidden="true">←&nbsp;</span>My patterns
      </Link>
      <h1 id="pattern-heading" className="mt-2 text-2xl font-semibold">
        {pattern.data.title}
      </h1>
      <p className="text-muted">
        {pattern.data.designer ? `by ${pattern.data.designer}` : "Designer not listed"}
      </p>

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
          <PdfViewer
            file={file.data}
            patternId={id}
            initialPage={pattern.data.last_viewed_page ?? 1}
          />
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
