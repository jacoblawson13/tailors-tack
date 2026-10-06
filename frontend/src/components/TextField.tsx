import { useId, type InputHTMLAttributes } from "react";

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  error?: string | undefined;
  hint?: string;
}

/** A labelled input. The hint and error are tied to it with aria-describedby. */
export function TextField({ label, error, hint, className, ...inputProps }: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  return (
    <div className={className}>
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
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`mt-1 block min-h-11 w-full rounded-md border bg-white px-3 py-2 text-base ${
          error ? "border-2 border-danger" : "border-ink/30"
        }`}
        {...inputProps}
      />
      {error && <FieldError id={errorId} message={error} />}
    </div>
  );
}

/** Error text starts with "Error:" so the meaning never depends on its red color. */
export function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} className="mt-1 text-sm font-medium text-danger">
      <span className="sr-only">Error: </span>
      <span aria-hidden="true">⚠ </span>
      {message}
    </p>
  );
}
