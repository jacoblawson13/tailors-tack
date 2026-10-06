import type { ReactNode } from "react";

/** A message about the whole form or page. role="alert" makes screen readers announce it. */
export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-md border-2 border-danger bg-danger/5 p-3 text-ink">
      <span className="font-semibold">Problem: </span>
      {children}
    </div>
  );
}
