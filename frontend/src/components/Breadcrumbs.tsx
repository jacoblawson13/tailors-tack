import { Link } from "react-router";

/** Projects › Sewing › Dresses: where she is, with a link back up to each folder. */
export function Breadcrumbs({
  trail,
  current,
}: {
  trail: { id: number | null; name: string }[];
  current: string;
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        {trail.map((crumb) => (
          <li key={crumb.id ?? "top"} className="flex items-center gap-1">
            <Link
              to={crumb.id === null ? "/projects" : `/projects/${String(crumb.id)}`}
              className="text-thread underline underline-offset-4"
            >
              {crumb.name}
            </Link>
            <span aria-hidden="true" className="text-muted">
              ›
            </span>
          </li>
        ))}
        <li aria-current="page" className="font-semibold">
          {current}
        </li>
      </ol>
    </nav>
  );
}
