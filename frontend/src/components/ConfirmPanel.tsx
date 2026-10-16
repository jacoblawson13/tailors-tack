import { useEffect, useId, useRef } from "react";

import { Alert } from "./Alert";
import { Button } from "./Button";

interface ConfirmPanelProps {
  message: string;
  confirmLabel: string;
  pendingLabel: string;
  isPending: boolean;
  /** Why the last try failed, shown above the buttons. */
  error?: string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * An "Are you sure?" step shown in place, under the thing it is about.
 * Focus starts on Cancel, so a stray Enter never confirms. Escape cancels.
 */
export function ConfirmPanel({
  message,
  confirmLabel,
  pendingLabel,
  isPending,
  error,
  onConfirm,
  onCancel,
}: ConfirmPanelProps) {
  const messageId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  return (
    <div
      role="group"
      aria-labelledby={messageId}
      className="mt-3 space-y-3 rounded-card border border-line bg-surface p-4 shadow-card"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isPending) onCancel();
      }}
    >
      <p id={messageId}>{message}</p>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={isPending} onClick={onConfirm}>
          {isPending ? pendingLabel : confirmLabel}
        </Button>
        <Button ref={cancelRef} variant="secondary" disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
