import { printFile } from "../lib/printFile";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/**
 * Asked every time she prints: with her drawings on the pages, or the file as it
 * came. Either way the file opens in a new tab for the browser to print.
 */
export function PrintDialog({
  patternId,
  title,
  onClose,
}: {
  patternId: number;
  title: string;
  onClose: () => void;
}) {
  function print(drawings: boolean) {
    // Opened straight from the click, so Safari does not block the new tab.
    printFile(patternId, { drawings });
    onClose();
  }

  return (
    <Dialog title={`Print “${title}”`} onClose={onClose}>
      <p className="mt-3 text-ink">Would you like your drawings included?</p>
      <p className="mt-1 text-sm text-muted">Notes are not printed.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button
          onClick={() => {
            print(true);
          }}
        >
          Print with drawings
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            print(false);
          }}
        >
          Print without drawings
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
