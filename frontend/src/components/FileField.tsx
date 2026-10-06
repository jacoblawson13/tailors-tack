import { useId } from "react";

import { FieldError } from "./TextField";

interface FileFieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
  onChange: (file: File | null) => void;
}

export function FileField({ label, error, hint, onChange }: FileFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  return (
    <div>
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      <input
        id={id}
        type="file"
        accept="application/pdf,.pdf"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => {
          onChange(event.target.files?.[0] ?? null);
        }}
        className={`mt-1 block w-full rounded-md border bg-white p-2 text-base file:mr-3 file:min-h-10 file:rounded-md file:border-0 file:bg-ink file:px-4 file:text-paper ${
          error ? "border-2 border-danger" : "border-ink/30"
        }`}
      />
      {error && <FieldError id={errorId} message={error} />}
    </div>
  );
}
