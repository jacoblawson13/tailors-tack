import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A modal window over the page. Focus starts on its title, so a screen reader
 * says what opened, stays inside while it is open, and goes back to whatever
 * opened it on close.
 * Escape closes it unless `busy`.
 */
export function Dialog({
  title,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const headingId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    return () => {
      opener?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-card bg-paper p-6 shadow-card"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) {
            event.stopPropagation();
            onClose();
          }
          if (event.key !== "Tab") return;
          // Keep Tab inside the window.
          const focusable = Array.from(
            panel.current?.querySelectorAll<HTMLElement>(
              "a[href], button:not([disabled]), input:not([disabled]), select, textarea",
            ) ?? [],
          );
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <h2 ref={heading} id={headingId} tabIndex={-1} className="text-xl font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
