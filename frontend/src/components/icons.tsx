/** Drive-style item icons. Decorative: the name next to each says what it is. */

export function FolderIcon({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 32" aria-hidden="true" focusable="false" className={className}>
      <path d="M2 6a4 4 0 0 1 4-4h9l4 4h15a4 4 0 0 1 4 4v2H2z" className="fill-navy" />
      <path d="M2 11h36v15a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" className="fill-sky" />
    </svg>
  );
}

export function PatternIcon({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 40" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M4 2h17l9 9v25a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
        className="fill-wash stroke-navy"
        strokeWidth="2"
      />
      <path d="M21 2v9h9" className="fill-none stroke-navy" strokeWidth="2" />
      {/* A dashed cutting line, like on a printed pattern piece. */}
      <path d="M8 22h16M8 28h12" className="stroke-coral" strokeWidth="2" strokeDasharray="3 2" />
    </svg>
  );
}

/** A pattern folder: a small stack of pattern files, so it reads as "several files". */
export function PatternFolderIcon({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={className}>
      <rect
        x="10"
        y="2"
        width="26"
        height="30"
        rx="3"
        className="fill-wash stroke-sky"
        strokeWidth="2"
      />
      <rect
        x="6"
        y="5"
        width="26"
        height="30"
        rx="3"
        className="fill-wash stroke-sky"
        strokeWidth="2"
      />
      <path
        d="M4 8h15l7 7v21a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z"
        className="fill-white stroke-navy"
        strokeWidth="2"
      />
      <path d="M8 26h12M8 31h9" className="stroke-coral" strokeWidth="2" strokeDasharray="3 2" />
    </svg>
  );
}
