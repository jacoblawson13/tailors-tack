import { useId, useState, type ReactNode } from "react";

function remembered(key: string): boolean | null {
  try {
    const value = window.localStorage.getItem(key);
    return value === "open" ? true : value === "closed" ? false : null;
  } catch {
    return null;
  }
}

function remember(key: string, open: boolean): void {
  try {
    window.localStorage.setItem(key, open ? "open" : "closed");
  } catch {
    // Private browsing can refuse storage; the section still opens and closes.
  }
}

/**
 * Its heading is the button that opens it, and a one-line summary shows what is
 * inside while it is closed. With a `storageKey`, this browser remembers whether she
 * left it open; without one, it starts in `defaultOpen` every time.
 */
export function Disclosure({
  title,
  summary,
  storageKey,
  defaultOpen = false,
  className = "",
  children,
}: {
  title: string;
  /** What is inside, in a few words, shown beside the heading while closed. */
  summary: ReactNode;
  /** Where this browser remembers whether it was left open. Omit to not remember. */
  storageKey?: string;
  /** Initial state when this browser has no saved preference. */
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(
    () => (storageKey ? remembered(storageKey) : null) ?? defaultOpen,
  );
  const contentId = useId();
  const summaryId = useId();
  return (
    <section
      aria-label={title}
      className={`rounded-card border border-line bg-surface ${className}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 pr-3">
        <h2 className="text-lg font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={contentId}
            aria-describedby={open ? undefined : summaryId}
            className="flex min-h-11 items-center gap-2 rounded-card px-3 py-2 text-left hover:bg-wash"
            onClick={() => {
              setOpen(!open);
              if (storageKey) remember(storageKey, !open);
            }}
          >
            <span
              aria-hidden="true"
              className={`inline-block w-4 text-navy transition-transform ${open ? "rotate-90" : ""}`}
            >
              ▸
            </span>
            {title}
          </button>
        </h2>
        {!open && (
          <p id={summaryId} className="min-w-0 truncate text-sm text-muted">
            {summary}
          </p>
        )}
      </div>
      <div id={contentId} hidden={!open} className="border-t border-line px-3 pb-3">
        {children}
      </div>
    </section>
  );
}
