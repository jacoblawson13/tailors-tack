import type { Ref } from "react";

import type { Outcome } from "../lib/useFolderDrop";

/**
 * The result of the last drop, move or change, read out to screen readers.
 * `ref` lets a page move focus to a success message whose trigger has gone.
 */
export function OutcomeLine({
  outcome,
  ref,
}: {
  outcome: Outcome | null;
  ref?: Ref<HTMLParagraphElement>;
}) {
  return (
    <>
      <p ref={ref} role="status" tabIndex={-1} className="mt-4 font-medium empty:hidden">
        {outcome?.ok && (
          <>
            <span aria-hidden="true">✓ </span>
            {outcome.text}
          </>
        )}
      </p>
      {outcome && !outcome.ok && (
        <p role="alert" className="mt-4 font-medium text-danger">
          <span aria-hidden="true">! </span>
          {outcome.text}
        </p>
      )}
    </>
  );
}
