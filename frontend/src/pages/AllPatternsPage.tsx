import { Link, useSearchParams } from "react-router";

import { errorMessage } from "../api/client";
import { usePatterns } from "../api/queries";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button } from "../components/Button";
import { OutcomeLine } from "../components/Outcome";
import { Pagination, readPage } from "../components/Pagination";
import { PatternTile } from "../components/PatternTile";
import { ProjectsShell, useItemMenus } from "../components/ProjectsShell";
import { useFolderDrop } from "../lib/useFolderDrop";
import { useOnlineStatus } from "../lib/useOnlineStatus";

/**
 * Every pattern in her library, shown inside the Projects section so she can drag
 * any of them onto a folder in the tree, or add it to projects from its ⋯ menu.
 */
export function AllPatternsPage() {
  const online = useOnlineStatus();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const page = readPage(params);
  const patterns = usePatterns(page, q);
  const folders = useFolderDrop();
  const menus = useItemMenus(folders);

  return (
    <ProjectsShell folders={folders}>
      <section aria-labelledby="all-patterns-heading">
        <Breadcrumbs trail={[{ id: null, name: "Projects" }]} current="All patterns" />
        <h1 id="all-patterns-heading" className="mt-2 text-2xl font-semibold">
          All patterns
        </h1>
        <p className="mt-1 text-muted">
          Drag a pattern onto a folder on the left, or use its ⋯ menu to add it to projects.
        </p>

        <form
          key={q}
          role="search"
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const box = event.currentTarget.elements.namedItem("q") as HTMLInputElement;
            const search = box.value.trim();
            setParams(search ? { q: search } : {});
          }}
        >
          <div className="min-w-48 flex-1">
            <label htmlFor="all-patterns-search" className="mb-1 block font-medium">
              Search patterns
            </label>
            <input
              id="all-patterns-search"
              name="q"
              defaultValue={q}
              maxLength={200}
              placeholder="Title, designer or tag"
              className="min-h-11 w-full rounded-control border border-field bg-surface px-3"
            />
          </div>
          <Button>Search</Button>
          {q && (
            <Link className="text-thread underline" to="/projects/all">
              Clear search
            </Link>
          )}
        </form>

        <OutcomeLine outcome={folders.outcome} />

        <div className="mt-6">
          {patterns.isPending ? (
            <p role="status" className="text-muted">
              Loading your patterns…
            </p>
          ) : patterns.isError ? (
            <div role="alert" className="space-y-3">
              <p>We couldn’t load your patterns. {errorMessage(patterns.error)}</p>
              <Button
                variant="secondary"
                disabled={patterns.isRefetching}
                onClick={() => void patterns.refetch()}
              >
                {patterns.isRefetching ? "Trying again…" : "Try again"}
              </Button>
            </div>
          ) : patterns.data.items.length === 0 ? (
            <div className="rounded-card border border-dashed border-line p-8 text-center">
              <h2 className="text-lg font-semibold">
                {q ? "No matching patterns" : "No patterns yet"}
              </h2>
              {online && !q && (
                <Link to="/patterns/new" className="mt-4 inline-block text-thread underline">
                  Add your first pattern
                </Link>
              )}
            </div>
          ) : (
            <>
              <ul
                aria-label="Patterns"
                className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3"
              >
                {patterns.data.items.map((pattern) => (
                  <PatternTile
                    key={pattern.id}
                    patternId={pattern.id}
                    title={pattern.title}
                    detail={pattern.designer ? `by ${pattern.designer}` : "Designer not listed"}
                    fromProjectId={null}
                    menuItems={menus.patternMenu(pattern, null)}
                  />
                ))}
              </ul>
              <Pagination path="/projects/all" page={page} total={patterns.data.total} />
            </>
          )}
        </div>
        {menus.dialog}
      </section>
    </ProjectsShell>
  );
}
