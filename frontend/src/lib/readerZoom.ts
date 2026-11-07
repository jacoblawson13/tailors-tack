/** Discrete zoom buttons and continuous touch zoom share the same stored index. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3] as const;
export const FIT_WIDTH = 2;

export function zoomAtLevel(level: number): number {
  const position = Math.min(Math.max(level, 0), ZOOM_LEVELS.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(lower + 1, ZOOM_LEVELS.length - 1);
  const start = ZOOM_LEVELS[lower] ?? 1;
  const end = ZOOM_LEVELS[upper] ?? start;
  return start + (end - start) * (position - lower);
}

export function levelForZoom(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= ZOOM_LEVELS[0]) return 0;
  const last = ZOOM_LEVELS.length - 1;
  const maxZoom = ZOOM_LEVELS[last] ?? ZOOM_LEVELS[0];
  if (zoom >= maxZoom) return last;
  for (let i = 0; i < last; i += 1) {
    const start = ZOOM_LEVELS[i] ?? 1;
    const end = ZOOM_LEVELS[i + 1] ?? start;
    if (zoom <= end) return i + (zoom - start) / (end - start);
  }
  return last;
}

/** A button chooses the next preset, even after a pinch stopped between presets. */
export function nextZoomLevel(level: number, direction: -1 | 1): number {
  return direction === -1
    ? Math.max(0, Math.ceil(level - 1e-7) - 1)
    : Math.min(ZOOM_LEVELS.length - 1, Math.floor(level + 1e-7) + 1);
}
