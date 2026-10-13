export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toString()} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "12 days left" until a deleted pattern is removed for good. Never less than 1 day. */
export function formatDaysLeft(purgeAtIso: string, now: number = Date.now()): string {
  const days = Math.max(1, Math.ceil((Date.parse(purgeAtIso) - now) / DAY_MS));
  return days === 1 ? "1 day left" : `${String(days)} days left`;
}
