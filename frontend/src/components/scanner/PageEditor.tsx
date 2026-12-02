import { useEffect, useMemo, useRef, useState } from "react";

import { moveCorner, wholeImage, type Quad } from "../../lib/scanner/geometry";
import { copyImage, pageSize, renderPage, type ScanFilter } from "../../lib/scanner/image";
import { Button } from "../Button";

export interface Draft {
  source: HTMLCanvasElement;
  corners: Quad;
  turn: number;
  filter: ScanFilter;
  enhance: boolean;
  needsCrop: boolean;
}

interface EditorProps {
  draft: Draft;
  onChange: (draft: Draft) => void;
  onAccept: () => void;
  onRetake: () => void;
  busy: boolean;
}

const names = ["Top left", "Top right", "Bottom right", "Bottom left"];
const arrows = new Map([
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
]);

export function PageEditor({ draft, onChange, onAccept, onRetake, busy }: EditorProps) {
  const [cropping, setCropping] = useState(draft.needsCrop);
  const imageRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const previewSource = useMemo(() => {
    const scale = Math.min(1, 900 / Math.max(draft.source.width, draft.source.height));
    return copyImage(draft.source, draft.source.width * scale, draft.source.height * scale);
  }, [draft.source]);
  const { corners, turn, filter, enhance } = draft;

  useEffect(() => {
    const destination = imageRef.current;
    if (!destination) return;
    const image = cropping
      ? previewSource
      : renderPage(previewSource, corners, turn, filter, enhance, 900);
    destination.width = image.width;
    destination.height = image.height;
    destination.getContext("2d")?.drawImage(image, 0, 0);
  }, [corners, cropping, enhance, filter, previewSource, turn]);

  const { width, height } = cropping ? previewSource : pageSize(previewSource, corners, 900);
  const aspect = !cropping && turn % 2 ? height / width : width / height;
  return (
    <div className="space-y-3">
      {cropping && (
        <p className="text-sm text-muted">
          {draft.needsCrop ? "No clear page boundary found. " : ""}
          Drag the four corners to the edges of the page. You can also focus a corner and use the
          arrow keys.
        </p>
      )}
      <div
        ref={stageRef}
        className="relative mx-auto"
        style={{ width: `min(calc(100% - 3rem), 53dvh * ${String(aspect)})` }}
      >
        <canvas
          ref={imageRef}
          className="block w-full rounded-sm"
          role="img"
          aria-label={cropping ? "Original photo with crop handles" : "Corrected page preview"}
        />
        {cropping && (
          <>
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 size-full"
            >
              <polygon
                points={corners
                  .map(({ x, y }) => `${String(x * 100)},${String(y * 100)}`)
                  .join(" ")}
                fill="none"
                stroke="#4ade80"
                strokeWidth="3"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {corners.map((point, index) => (
              <button
                key={index}
                type="button"
                aria-label={`${names[index] ?? "Page"} crop corner`}
                className="absolute grid size-11 -translate-1/2 touch-none place-items-center rounded-full focus-visible:outline-2"
                style={{ left: `${String(point.x * 100)}%`, top: `${String(point.y * 100)}%` }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                  const bounds = stageRef.current?.getBoundingClientRect();
                  if (!bounds) return;
                  onChange({
                    ...draft,
                    corners: moveCorner(corners, index, {
                      x: (event.clientX - bounds.left) / bounds.width,
                      y: (event.clientY - bounds.top) / bounds.height,
                    }),
                  });
                }}
                onKeyDown={(event) => {
                  const delta = arrows.get(event.key);
                  if (!delta) return;
                  event.preventDefault();
                  const step = event.shiftKey ? 0.04 : 0.008;
                  onChange({
                    ...draft,
                    corners: moveCorner(corners, index, {
                      x: point.x + delta.x * step,
                      y: point.y + delta.y * step,
                    }),
                  });
                }}
              >
                <span className="size-5 rounded-full border-2 border-black bg-green-300 shadow" />
              </button>
            ))}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {cropping ? (
          <>
            <Button
              type="button"
              onClick={() => {
                setCropping(false);
              }}
            >
              Apply crop
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onChange({ ...draft, corners: wholeImage });
              }}
            >
              Use full image
            </Button>
          </>
        ) : (
          <>
            <Button type="button" onClick={onAccept} disabled={busy}>
              {busy ? "Preparing page…" : "Keep page"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCropping(true);
              }}
              disabled={busy}
            >
              Adjust crop
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onChange({ ...draft, turn: (turn + 3) % 4 });
              }}
              disabled={busy}
            >
              Rotate left
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onChange({ ...draft, turn: (turn + 1) % 4 });
              }}
              disabled={busy}
            >
              Rotate right
            </Button>
            <label className="inline-flex min-h-11 items-center gap-2 font-semibold">
              Filter
              <select
                className="min-h-11 rounded-control border border-field bg-surface px-2"
                value={filter}
                disabled={busy}
                onChange={(event) => {
                  onChange({ ...draft, filter: event.target.value as ScanFilter });
                }}
              >
                <option value="color">Original color</option>
                <option value="gray">Grayscale</option>
                <option value="mono">Black and white</option>
              </select>
            </label>
            <Button
              type="button"
              variant="secondary"
              aria-pressed={enhance}
              onClick={() => {
                onChange({ ...draft, enhance: !enhance });
              }}
              disabled={busy}
            >
              Enhance readability
            </Button>
          </>
        )}
        <Button type="button" variant="secondary" onClick={onRetake} disabled={busy}>
          Retake
        </Button>
      </div>
    </div>
  );
}
