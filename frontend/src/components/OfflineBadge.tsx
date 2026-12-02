import type { OfflineStatus } from "../api/useOfflineDownloads";

const RADIUS = 9;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** What the circle says, for screen readers and as a hover tooltip. */
export function offlineLabel(status: OfflineStatus): string {
  switch (status.state) {
    case "downloaded":
      return "Downloaded";
    case "downloading":
      return `Downloading, ${String(Math.round(status.fraction * 100))}%`;
    case "waiting":
      return "Waiting to download";
    case "failed":
      return "Download didn’t finish. It will try again when online.";
    case "none":
      return "";
  }
}

/**
 * The green download circle, like Spotify's: an outline that fills in as the bytes
 * arrive, then a check inside the ring once everything is on this device. The
 * shape changes as well as the colour, and the words are there for screen
 * readers, so nothing depends on colour alone.
 */
export function OfflineBadge({
  status,
  className = "",
}: {
  status: OfflineStatus;
  className?: string;
}) {
  if (status.state === "none") return null;
  const label = offlineLabel(status);
  const done = status.state === "downloaded";
  const failed = status.state === "failed";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center gap-1 ${className}`}
    >
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" focusable="false">
        {/* The track, then the green arc that grows clockwise from the top. */}
        <circle
          cx="12"
          cy="12"
          r={RADIUS}
          fill="none"
          strokeWidth="2.5"
          className={failed ? "stroke-warning" : "stroke-line"}
          strokeDasharray={status.state === "waiting" ? "3 3" : undefined}
        />
        {!failed && (
          <circle
            cx="12"
            cy="12"
            r={RADIUS}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="stroke-success transition-[stroke-dashoffset] duration-200"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - (done ? 1 : status.fraction))}
            transform="rotate(-90 12 12)"
          />
        )}
        {done && (
          <path
            d="M7.5 12.5l3 3 6-6.5"
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-success"
          />
        )}
        {failed && (
          <path
            d="M12 7.5v5.5M12 16v.5"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="stroke-warning"
          />
        )}
      </svg>
    </span>
  );
}
