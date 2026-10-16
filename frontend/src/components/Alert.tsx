import type { ReactNode } from "react";

/** A message about the whole form or page. role="alert" makes screen readers announce it. */
export function Alert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex gap-2.5 rounded-card border-2 border-danger bg-danger/5 p-3 text-ink"
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-full bg-danger text-sm font-bold text-white"
      >
        !
      </span>
      <p>
        <span className="font-semibold">Problem: </span>
        {children}
      </p>
    </div>
  );
}
