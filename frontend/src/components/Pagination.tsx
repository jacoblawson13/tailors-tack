import { Link } from "react-router";

import { PAGE_SIZE } from "../api/queries";

/** Previous and next links for a list page. Hidden when everything fits on one page. */
export function Pagination({ path, page, total }: { path: string; page: number; total: number }) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pageCount === 1) return null;
  const linkClass =
    "inline-flex min-h-11 items-center rounded-md border border-ink/30 bg-white px-4";
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-4">
      {page > 1 ? (
        <Link to={`${path}?page=${String(page - 1)}`} className={linkClass}>
          Previous page
        </Link>
      ) : (
        <span />
      )}
      <p>
        Page {page} of {pageCount}
      </p>
      {page < pageCount ? (
        <Link to={`${path}?page=${String(page + 1)}`} className={linkClass}>
          Next page
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** The page number in the URL, or 1 if it is missing or not a whole number. */
export function readPage(params: URLSearchParams): number {
  const page = Number(params.get("page") ?? "1");
  return Number.isInteger(page) && page >= 1 ? page : 1;
}
