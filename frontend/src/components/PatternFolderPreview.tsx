import { PatternFolderIcon } from "./icons";
import { PatternPreview } from "./PatternPreview";

/**
 * A pattern folder's picture: the cover file's first page on a small stack of
 * sheets, with a folder badge so it still reads as a folder. With no cover it is
 * the plain folder icon. Decorative: the folder's name beside it names it.
 */
export function PatternFolderPreview({ coverId }: { coverId: number | null | undefined }) {
  if (coverId == null) return <PatternFolderIcon className="size-14 shrink-0" />;
  return (
    <span className="relative inline-flex shrink-0 pt-1 pr-1.5" aria-hidden="true">
      {/* A second sheet peeking out behind: "more than one file in here". */}
      <span className="absolute top-0 right-0 h-18 w-14 rounded-sm border border-sky/60 bg-wash" />
      <span className="relative">
        <PatternPreview patternId={coverId} />
      </span>
      <span className="absolute -right-1 -bottom-1 rounded-md bg-white p-0.5 shadow-sm">
        <PatternFolderIcon className="size-6" />
      </span>
    </span>
  );
}
