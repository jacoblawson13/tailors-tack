import { useSearchParams } from "react-router";

const PARAM = "project";

/**
 * The project whose notes the reader shows, kept in the URL (`?project=12`) so a
 * saved link or a reload reopens the same project.
 * Changing it replaces the history entry: it is a view setting, not a place to go
 * Back to. With none, the reader shows the first project the pattern is in.
 */
export function useSelectedProjectId(): [number | null, (projectId: number | null) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = Number(searchParams.get(PARAM));
  const selected = Number.isInteger(raw) && raw >= 1 ? raw : null;

  function select(projectId: number | null) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (projectId === null) next.delete(PARAM);
        else next.set(PARAM, String(projectId));
        return next;
      },
      { replace: true },
    );
  }

  return [selected, select];
}
