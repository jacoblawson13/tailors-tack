import { useEffect, useId, useRef, useState } from "react";

import { FieldError, fieldClasses } from "./TextField";

interface FileFieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
  selectedFile?: File | null;
  onChange: (file: File | null) => void;
}

export function FileField({ label, error, hint, selectedFile, onChange }: FileFieldProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [showFileFallback, setShowFileFallback] = useState(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input || !selectedFile || input.files?.[0] === selectedFile) return;
    // A browser may prohibit rebuilding its native file selection. The File
    // stays available to the form through React state either way.
    try {
      const transfer = new DataTransfer();
      transfer.items.add(selectedFile);
      input.files = transfer.files;
      setShowFileFallback(input.files[0] !== selectedFile);
    } catch {
      setShowFileFallback(true);
    }
  }, [selectedFile]);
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
        accept="application/pdf,.pdf"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => {
          setShowFileFallback(false);
          onChange(event.target.files?.[0] ?? null);
        }}
        className={`mt-1 block ${fieldClasses(error)} p-2 file:mr-3 file:min-h-10 file:rounded-control file:border-0 file:bg-thread file:px-4 file:font-semibold file:text-white`}
      />
      {showFileFallback && selectedFile && (
        <p className="mt-1 text-sm text-muted" role="note">
          Selected PDF retained: {selectedFile.name}
        </p>
      )}
      {error && <FieldError id={errorId} message={error} />}
    </div>
  );
}
