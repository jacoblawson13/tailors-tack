import { useEffect, useRef, useState } from "react";

import { createDetector, steadyDocument } from "../../lib/scanner/detect";
import type { Quad } from "../../lib/scanner/geometry";
import { copyImage } from "../../lib/scanner/image";
import { Button } from "../Button";

type TorchTrack = MediaTrackCapabilities & { torch?: boolean };

function supportsFlash(track: MediaStreamTrack) {
  try {
    const capabilities: TorchTrack = track.getCapabilities();
    return Boolean(capabilities.torch);
  } catch {
    return false;
  }
}

interface CameraProps {
  onCapture: (canvas: HTMLCanvasElement, corners: Quad | null) => void;
  onPhoto: (file: File) => Promise<void>;
  automatic: boolean;
  onAutomaticChange: (value: boolean) => void;
}

export function Camera({ onCapture, onPhoto, automatic, onAutomaticChange }: CameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [request, setRequest] = useState({ facingMode: "environment" });
  const [size, setSize] = useState({ width: 4, height: 3 });
  const [cameraState, setCameraState] = useState<"loading" | "ready" | "paused" | "unavailable">(
    "loading",
  );
  const [message, setMessage] = useState("");
  const [guide, setGuide] = useState<Quad | null>(null);
  const [canSwitch, setCanSwitch] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [torch, setTorch] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);

  useEffect(() => {
    const input = photoInput.current;
    function cancel() {
      setPhotoLoading(false);
    }
    input?.addEventListener("cancel", cancel);
    return () => input?.removeEventListener("cancel", cancel);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const controller = new AbortController();
    const stopped = () => controller.signal.aborted;
    async function open(video: HTMLVideoElement) {
      try {
        const media = navigator.mediaDevices as MediaDevices | undefined;
        if (!media) throw new Error("The camera needs a secure HTTPS connection.");
        const videoSettings = { width: { ideal: 2560 }, height: { ideal: 1920 } };
        let next: MediaStream;
        try {
          next = await media.getUserMedia({
            audio: false,
            video: { ...videoSettings, facingMode: { exact: request.facingMode } },
          });
        } catch (error) {
          if (stopped()) return;
          if (
            !(error instanceof DOMException) ||
            !["OverconstrainedError", "NotFoundError"].includes(error.name) ||
            request.facingMode !== "environment"
          )
            throw error;
          next = await media.getUserMedia({ audio: false, video: videoSettings });
        }
        if (stopped()) {
          next.getTracks().forEach((track) => {
            track.stop();
          });
          return;
        }
        stream.current = next;
        const [track] = next.getVideoTracks();
        if (!track) throw new Error("No video track.");
        track.addEventListener(
          "ended",
          () => {
            if (stopped()) return;
            setMessage("The camera disconnected. Retry or choose a photo.");
            setCameraState("unavailable");
          },
          { once: true },
        );
        video.srcObject = next;
        try {
          await video.play();
          if (stopped()) return;
          setCameraState("ready");
        } catch (error) {
          if (stopped()) return;
          if (!(error instanceof DOMException) || error.name !== "NotAllowedError") throw error;
          setCameraState("paused");
        }
        setCanTorch(supportsFlash(track));
        const devices = await media.enumerateDevices().catch(() => []);
        if (!stopped())
          setCanSwitch(devices.filter((device) => device.kind === "videoinput").length > 1);
      } catch (error) {
        if (stopped()) return;
        stream.current?.getTracks().forEach((track) => {
          track.stop();
        });
        stream.current = null;
        setCameraState("unavailable");
        setMessage(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Camera access was denied. Allow access in Safari settings or choose a photo."
            : "The camera is unavailable. Retry on HTTPS or choose a photo.",
        );
      }
    }
    void open(video);
    return () => {
      controller.abort();
      stream.current?.getTracks().forEach((track) => {
        track.stop();
      });
      stream.current = null;
      video.srcObject = null;
    };
  }, [request]);

  useEffect(() => {
    if (cameraState !== "ready" || photoLoading) return;
    const video = videoRef.current;
    if (!video) return;
    let detect: ReturnType<typeof createDetector> | undefined;
    let previous: Quad | null = null;
    let stableSince = 0;
    let lastSeen = 0;
    let captured = false;
    let lastWidth = 0;
    let lastHeight = 0;
    const interval = window.setInterval(() => {
      if (captured || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      const { videoWidth: width, videoHeight: height } = video;
      try {
        detect ??= createDetector();
        const corners = detect(video, width, height);
        const now = performance.now();
        if (lastWidth !== width || lastHeight !== height) {
          lastWidth = width;
          lastHeight = height;
          setSize({ width, height });
          previous = null;
        }
        if (!corners) {
          // Ignore a single missed sample as autofocus or exposure settles.
          if (now - lastSeen >= 280) {
            previous = null;
            setGuide(null);
          }
          return;
        }
        if (!previous || now - lastSeen >= 350 || !steadyDocument(previous, corners)) {
          stableSince = now;
          previous = corners;
        }
        lastSeen = now;
        setGuide(corners);
        if (automatic && now - stableSince >= 560) {
          captured = true;
          onCapture(copyImage(video, width, height), corners);
        }
      } catch {
        setGuide(null);
        setMessage(
          "Automatic edge detection is unavailable. You can still capture and adjust the corners.",
        );
        window.clearInterval(interval);
      }
    }, 140);
    return () => {
      window.clearInterval(interval);
    };
  }, [automatic, cameraState, onCapture, photoLoading]);

  async function startPreview() {
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.play();
      if (!stream.current?.active) return;
      setMessage("");
      setCameraState("ready");
    } catch {
      setMessage("The camera preview couldn’t start. Try again or choose a photo.");
    }
  }

  function restart(facingMode: string) {
    setCameraState("loading");
    setGuide(null);
    setCanSwitch(false);
    setCanTorch(false);
    setTorch(false);
    setMessage("");
    setRequest({ facingMode });
  }

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const constraint: MediaTrackConstraintSet & { torch: boolean } = { torch: !torch };
      await track.applyConstraints({ advanced: [constraint] });
      if (stream.current?.getVideoTracks()[0] === track) setTorch(!torch);
    } catch {
      setMessage("The flash couldn’t be changed.");
    }
  }

  function manualCapture() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight || video.readyState < 2) {
      setMessage("The camera is still getting its first frame. Try again in a moment.");
      return;
    }
    try {
      onCapture(copyImage(video, video.videoWidth, video.videoHeight), null);
    } catch {
      setMessage("Couldn’t capture that frame. Try again or choose a photo.");
    }
  }

  return (
    <div className="space-y-3">
      <div hidden={cameraState === "unavailable"}>
        <div
          className="relative mx-auto max-w-full overflow-hidden rounded-control bg-black"
          style={{ width: `min(100%, 62dvh * ${String(size.width / size.height)})` }}
        >
          <video ref={videoRef} className="block w-full" autoPlay muted playsInline />
          {guide && (
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 size-full"
            >
              <polygon
                points={guide.map(({ x, y }) => `${String(x * 100)},${String(y * 100)}`).join(" ")}
                fill="rgb(74 222 128 / 0.15)"
                stroke="#4ade80"
                strokeWidth="3"
                vectorEffect="non-scaling-stroke"
              />
              {guide.map(({ x, y }, index) => (
                <circle key={index} cx={x * 100} cy={y * 100} r="1" fill="white" />
              ))}
            </svg>
          )}
        </div>
      </div>
      <p className="text-sm text-muted" role="status">
        {(photoLoading && "Opening photo…") ||
          message ||
          (cameraState === "loading"
            ? "Starting the camera…"
            : cameraState === "paused"
              ? "Tap Start preview to turn on the camera preview."
              : guide && automatic
                ? "Hold still to capture."
                : guide
                  ? "Document edges detected."
                  : "Keep all four page corners inside the frame.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {cameraState === "ready" && (
          <>
            <Button type="button" onClick={manualCapture} disabled={photoLoading}>
              Capture page
            </Button>
            <Button
              type="button"
              variant="secondary"
              aria-pressed={automatic}
              onClick={() => {
                onAutomaticChange(!automatic);
              }}
            >
              Auto capture
            </Button>
            {canTorch && (
              <Button
                type="button"
                variant="secondary"
                aria-pressed={torch}
                onClick={() => void toggleTorch()}
              >
                Flash
              </Button>
            )}
            {canSwitch && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  restart(request.facingMode === "environment" ? "user" : "environment");
                }}
              >
                Switch camera
              </Button>
            )}
          </>
        )}
        {cameraState === "paused" && (
          <Button type="button" onClick={() => void startPreview()}>
            Start preview
          </Button>
        )}
        {cameraState === "unavailable" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              restart("environment");
            }}
          >
            Retry camera
          </Button>
        )}
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-field bg-surface px-5 font-semibold focus-within:outline">
          Choose photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onClick={() => {
              setPhotoLoading(true);
            }}
            ref={photoInput}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file)
                void onPhoto(file).finally(() => {
                  setPhotoLoading(false);
                });
              else setPhotoLoading(false);
            }}
          />
        </label>
      </div>
    </div>
  );
}
