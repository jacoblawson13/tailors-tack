import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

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

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-[3px]">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-y-auto rounded-[24px] border border-white/80 bg-white p-5 shadow-[0_24px_80px_rgb(7_70_106/0.24)] sm:p-7"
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
          if (
            event.shiftKey &&
            (document.activeElement === first || document.activeElement === heading.current)
          ) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="text-xl font-semibold tracking-tight text-ink sm:text-2xl"
        >
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
