import { useEffect, useId, useRef, useState } from "react";

import { FieldError, fieldClasses } from "./TextField";

interface FileFieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
  /** What the picker offers, as in the `accept` attribute. */
  accept: string;
  /** Let her choose several files at once. */
  multiple?: boolean;
  selectedFiles?: readonly File[];
  onChange: (files: File[]) => void;
}

export function FileField({
  label,
  error,
  hint,
  accept,
  multiple = false,
  selectedFiles = [],
  onChange,
}: FileFieldProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [showFileFallback, setShowFileFallback] = useState(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input || selectedFiles.length === 0 || sameFiles(input.files, selectedFiles)) return;
    // A browser may prohibit rebuilding its native file selection. The Files
    // stay available to the form through React state either way.
    try {
      const transfer = new DataTransfer();
      for (const file of selectedFiles) transfer.items.add(file);
      input.files = transfer.files;
      setShowFileFallback(!sameFiles(input.files, selectedFiles));
    } catch {
      setShowFileFallback(true);
    }
  }, [selectedFiles]);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  return (
    <div>
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => {
          setShowFileFallback(false);
          onChange(Array.from(event.target.files ?? []));
        }}
        className={`mt-1 block ${fieldClasses(error)} p-2 file:mr-3 file:min-h-10 file:rounded-control file:border-0 file:bg-thread file:px-4 file:font-semibold file:text-white`}
      />
      {showFileFallback && selectedFiles.length === 1 && (
        <p className="mt-1 text-sm text-muted" role="note">
          Selected file retained: {selectedFiles[0]?.name}
        </p>
      )}
      {selectedFiles.length > 1 && (
        <div className="mt-2 text-sm">
          <p id={`${id}-order`}>
            {String(selectedFiles.length)} files chosen. They become one file, a page each, in this
            order:
          </p>
          <ol aria-labelledby={`${id}-order`} className="mt-1 list-decimal space-y-0.5 pl-6">
            {selectedFiles.map((file, index) => (
              <li key={`${String(index)}-${file.name}`}>{file.name}</li>
            ))}
          </ol>
        </div>
      )}
      {error && <FieldError id={errorId} message={error} />}
    </div>
  );
}

function sameFiles(chosen: FileList | null, files: readonly File[]): boolean {
  return chosen?.length === files.length && files.every((file, i) => chosen[i] === file);
}
