import { Link, useLocation, useSearchParams } from "react-router";

import { errorMessage } from "../api/client";
import { PAGE_SIZE, usePatterns } from "../api/queries";
import { Button } from "../components/Button";
import { formatDate, formatFileSize } from "../lib/format";

export interface AddedState {
  added?: string;
}

function readPage(params: URLSearchParams): number {
  const page = Number(params.get("page") ?? "1");
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export function LibraryPage() {
  const [params] = useSearchParams();
  const page = readPage(params);
  const location = useLocation();
  const added = (location.state as AddedState | null)?.added;
  const { data, isPending, isError, error, refetch, isRefetching } = usePatterns(page);

  return (
    <section aria-labelledby="library-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="library-heading" className="text-2xl font-semibold">
          My patterns
        </h1>
        <Link
          to="/patterns/new"
          className="inline-flex min-h-11 items-center rounded-md bg-thread px-5 font-medium text-white"
        >
          Add pattern
        </Link>
      </div>

      {added && (
        <p role="status" className="mt-4 rounded-md border border-ink/20 bg-white p-3">
          <span aria-hidden="true">✓ </span>Added “{added}” to your library.
        </p>
      )}

      <div className="mt-6">
        {isPending ? (
          <p role="status" className="text-muted">
            Loading your patterns…
          </p>
        ) : isError ? (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load your patterns. {errorMessage(error)}</p>
            <Button variant="secondary" disabled={isRefetching} onClick={() => void refetch()}>
              {isRefetching ? "Trying again…" : "Try again"}
            </Button>
          </div>
        ) : data.total === 0 ? (
          <div className="rounded-lg border border-dashed border-ink/30 p-8 text-center">
            <h2 className="text-lg font-semibold">No patterns yet</h2>
            <p className="mt-2 text-muted">Upload a PDF pattern and it will appear here.</p>
            <Link to="/patterns/new" className="mt-4 inline-block text-thread underline">
              Add your first pattern
            </Link>
          </div>
        ) : data.items.length === 0 ? (
          <p>
            There are no patterns on page {page}.{" "}
            <Link to="/patterns" className="text-thread underline">
              Go to the first page
            </Link>
          </p>
        ) : (
          <>
            <p className="text-muted">
              {data.total} {data.total === 1 ? "pattern" : "patterns"}
            </p>
            <ul className="mt-3 divide-y divide-ink/10 rounded-lg border border-ink/10 bg-white">
              {data.items.map((pattern) => (
                <li key={pattern.id} className="p-4">
                  <h2 className="text-lg font-semibold">
                    <Link
                      to={`/patterns/${String(pattern.id)}`}
                      className="text-thread underline underline-offset-4"
                    >
                      {pattern.title}
                    </Link>
                  </h2>
                  <p className="text-muted">
                    {pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {formatFileSize(pattern.file_size_bytes)} · Added{" "}
                    {formatDate(pattern.created_at)}
                  </p>
                </li>
              ))}
            </ul>
            <Pagination page={page} total={data.total} />
          </>
        )}
      </div>
    </section>
  );
}

function Pagination({ page, total }: { page: number; total: number }) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pageCount === 1) return null;
  const linkClass =
    "inline-flex min-h-11 items-center rounded-md border border-ink/30 bg-white px-4";
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-4">
      {page > 1 ? (
        <Link to={`/patterns?page=${String(page - 1)}`} className={linkClass}>
          Previous page
        </Link>
      ) : (
        <span />
      )}
      <p>
        Page {page} of {pageCount}
      </p>
      {page < pageCount ? (
        <Link to={`/patterns?page=${String(page + 1)}`} className={linkClass}>
          Next page
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
