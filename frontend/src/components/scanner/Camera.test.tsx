import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDetector, steadyDocument } from "../../lib/scanner/detect";
import { wholeImage } from "../../lib/scanner/geometry";
import { copyImage } from "../../lib/scanner/image";
import { Camera } from "./Camera";

vi.mock("../../lib/scanner/detect", () => ({
  createDetector: vi.fn(),
  steadyDocument: vi.fn(),
}));
vi.mock("../../lib/scanner/image", () => ({ copyImage: vi.fn() }));

const onCapture = vi.fn();
const onPhoto = vi.fn<(file: File) => Promise<void>>();
const onAutomaticChange = vi.fn();

function fixture() {
  const events = new Map<string, EventListenerOrEventListenerObject>();
  const track = {
    stop: vi.fn(),
    getCapabilities: vi.fn(() => ({ torch: true })),
    applyConstraints: vi.fn().mockResolvedValue(undefined),
    addEventListener: vi.fn((type: string, handler: EventListenerOrEventListenerObject) => {
      events.set(type, handler);
    }),
  };
  const stream = {
    active: true,
    getTracks: () => [track],
    getVideoTracks: () => [track],
  };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  const enumerateDevices = vi.fn().mockResolvedValue([
    { kind: "videoinput", deviceId: "back" },
    { kind: "videoinput", deviceId: "front" },
  ]);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia, enumerateDevices },
  });
  return { stream, track, events, getUserMedia, enumerateDevices };
}

function mount(automatic = false) {
  return render(
    <Camera
      automatic={automatic}
      onCapture={onCapture}
      onPhoto={onPhoto}
      onAutomaticChange={onAutomaticChange}
    />,
  );
}

async function readyVideo() {
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Capture page" })).toBeVisible();
  });
  const video = document.querySelector("video");
  if (!video) throw new Error("Missing camera preview");
  Object.defineProperties(video, {
    videoWidth: { configurable: true, value: 640 },
    videoHeight: { configurable: true, value: 480 },
    readyState: { configurable: true, value: 3 },
  });
  return video;
}

describe("scanner camera", () => {
  const originalMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  beforeEach(() => {
    vi.clearAllMocks();
    fixture();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.mocked(createDetector).mockImplementation(() => vi.fn(() => null));
    vi.mocked(steadyDocument).mockReturnValue(true);
    vi.mocked(copyImage).mockImplementation((_source, width, height) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      return canvas;
    });
    onPhoto.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalMedia) Object.defineProperty(navigator, "mediaDevices", originalMedia);
    else Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("requests the rear camera, captures a frame manually, and stops tracks on unmount", async () => {
    const media = fixture();
    const user = userEvent.setup();
    const view = mount();
    await readyVideo();
    expect(media.getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        width: { ideal: 2560 },
        height: { ideal: 1920 },
        facingMode: { exact: "environment" },
      },
    });
    await user.click(screen.getByRole("button", { name: "Capture page" }));
    expect(onCapture).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), null);
    expect(copyImage).toHaveBeenCalledWith(expect.any(HTMLVideoElement), 640, 480);
    view.unmount();
    expect(media.track.stop).toHaveBeenCalled();
  });

  it("supports manual capture without forcing auto capture, and toggles the setting", async () => {
    const user = userEvent.setup();
    mount(false);
    await readyVideo();
    expect(screen.getByRole("button", { name: "Auto capture" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await user.click(screen.getByRole("button", { name: "Auto capture" }));
    expect(onAutomaticChange).toHaveBeenCalledWith(true);
  });

  it("changes torch constraints and switches to the front camera when available", async () => {
    const media = fixture();
    const user = userEvent.setup();
    mount();
    await readyVideo();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Switch camera" })).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Flash" }));
    await waitFor(() => {
      expect(media.track.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      });
    });
    expect(screen.getByRole("button", { name: "Flash" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Switch camera" }));
    await waitFor(() => {
      expect(media.getUserMedia).toHaveBeenCalledTimes(2);
    });
    expect(media.getUserMedia).toHaveBeenLastCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({ facingMode: { exact: "user" } }) as MediaTrackConstraints,
      }),
    );
    expect(media.track.stop).toHaveBeenCalled();
  });

  it("reports flash failures without interrupting the camera", async () => {
    const media = fixture();
    media.track.applyConstraints.mockRejectedValue(new Error("flash disabled"));
    const user = userEvent.setup();
    mount();
    await readyVideo();
    await user.click(screen.getByRole("button", { name: "Flash" }));
    expect(await screen.findByText("The flash couldn’t be changed.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Capture page" })).toBeVisible();
  });

  it("falls back to an unconstrained camera when the rear camera is unavailable", async () => {
    const media = fixture();
    media.getUserMedia
      .mockRejectedValueOnce(new DOMException("rear not found", "OverconstrainedError"))
      .mockResolvedValueOnce(media.stream);
    mount();
    await readyVideo();
    expect(media.getUserMedia).toHaveBeenCalledTimes(2);
    expect(media.getUserMedia).toHaveBeenLastCalledWith({
      audio: false,
      video: { width: { ideal: 2560 }, height: { ideal: 1920 } },
    });
  });

  it("handles denied camera access and makes a retry available", async () => {
    const media = fixture();
    media.getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText(/Camera access was denied/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry camera" }));
    await readyVideo();
    expect(media.getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("shows a recovery path if camera APIs are unavailable on an insecure origin", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    mount();
    expect(await screen.findByText(/camera is unavailable/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry camera" })).toBeVisible();
    expect(screen.getByLabelText("Choose photo")).toBeVisible();
  });

  it("recovers when autoplay is blocked but camera permission was granted", async () => {
    fixture();
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockRejectedValueOnce(new DOMException("tap required", "NotAllowedError"))
      .mockResolvedValue(undefined);
    const user = userEvent.setup();
    mount();
    expect(await screen.findByRole("button", { name: "Start preview" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Start preview" }));
    await readyVideo();
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("detects camera disconnection and offers retry", async () => {
    const media = fixture();
    mount();
    await readyVideo();
    const ended = media.events.get("ended");
    expect(typeof ended).toBe("function");
    act(() => {
      if (typeof ended === "function") ended(new Event("ended"));
    });
    expect(screen.getByText(/camera disconnected/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry camera" })).toBeVisible();
  });

  it("opens selected photos as an alternative to the live camera", async () => {
    const user = userEvent.setup();
    mount();
    const photo = new File(["photo"], "sample.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("Choose photo"), photo);
    await waitFor(() => {
      expect(onPhoto).toHaveBeenCalledWith(photo);
    });
  });

  it("automatically captures only after a detected document remains steady", async () => {
    // Exercise the real detection interval without intercepting Testing Library timers.
    // A page that keeps moving must never be auto-captured, even after a long wait.
    const detector = vi.fn(() => wholeImage);
    vi.mocked(createDetector).mockReturnValue(detector);
    vi.mocked(steadyDocument).mockReturnValue(false);

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        window.setTimeout(() => {
          resolve();
        }, ms);
      });

    mount(true);
    await readyVideo();

    await waitFor(() => {
      expect(detector.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText("Hold still to capture.")).toBeVisible();

    await act(async () => {
      await sleep(900);
    });
    expect(steadyDocument).toHaveBeenCalled();
    expect(onCapture).not.toHaveBeenCalled();

    // Once the page stops moving, the scanner must still wait for a stable
    // observation window rather than taking a photo immediately.
    vi.mocked(steadyDocument).mockReturnValue(true);
    await act(async () => {
      await sleep(200);
    });
    expect(onCapture).not.toHaveBeenCalled();

    await waitFor(
      () => {
        expect(onCapture).toHaveBeenCalledOnce();
      },
      { timeout: 3500 },
    );
    expect(onCapture).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), wholeImage);

    // The same steady page is never captured a second time.
    await act(async () => {
      await sleep(200);
    });
    expect(onCapture).toHaveBeenCalledOnce();
  });

  it("stops automatic detection on errors but keeps manual controls usable", async () => {
    const detector = vi.fn(() => {
      throw new Error("no pixels");
    });
    vi.mocked(createDetector).mockReturnValue(detector);

    // Spy without replacing the real timer: Testing Library also uses intervals
    // while waiting for elements, so intercepting callbacks races its polling.
    const intervals = vi.spyOn(window, "setInterval");
    const clearedIntervals = vi.spyOn(window, "clearInterval");
    mount(true);
    await readyVideo();

    expect(await screen.findByText(/Automatic edge detection is unavailable/)).toBeVisible();
    expect(detector).toHaveBeenCalledOnce();

    const cameraIntervalIndex = intervals.mock.calls.findIndex(([, delay]) => delay === 140);
    expect(cameraIntervalIndex).toBeGreaterThanOrEqual(0);
    expect(clearedIntervals).toHaveBeenCalledWith(
      intervals.mock.results[cameraIntervalIndex]?.value,
    );

    await userEvent.setup().click(screen.getByRole("button", { name: "Capture page" }));
    expect(onCapture).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), null);
  });

  it("keeps basic capture usable when flash capabilities or camera enumeration fail", async () => {
    const media = fixture();
    media.track.getCapabilities.mockImplementation(() => {
      throw new Error("unsupported");
    });
    media.enumerateDevices.mockRejectedValue(new Error("blocked"));
    mount();
    await readyVideo();
    expect(screen.queryByRole("button", { name: "Flash" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch camera" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Capture page" })).toBeEnabled();
  });

  it("explains when a paused preview fails to restart, without concealing the photo option", async () => {
    fixture();
    vi.spyOn(HTMLMediaElement.prototype, "play")
      .mockRejectedValueOnce(new DOMException("tap required", "NotAllowedError"))
      .mockRejectedValueOnce(new Error("Playback rejected"));
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Start preview" }));
    expect(await screen.findByText(/camera preview couldn’t start/)).toBeVisible();
    expect(screen.getByLabelText("Choose photo")).toBeInTheDocument();
  });

  it("ignores manual captures until the camera supplies a nonzero frame size", async () => {
    const user = userEvent.setup();
    mount();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Capture page" })).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Capture page" }));
    expect(onCapture).not.toHaveBeenCalled();
  });

  it("clears the photo loading message when the native picker is cancelled", () => {
    mount();
    const input = screen.getByLabelText("Choose photo");
    fireEvent.click(input);
    expect(screen.getByText("Opening photo…")).toBeVisible();
    fireEvent(input, new Event("cancel"));
    expect(screen.queryByText("Opening photo…")).not.toBeInTheDocument();
  });

  it("reports manual capture failures without invoking onCapture", async () => {
    const user = userEvent.setup();
    mount();
    await readyVideo();
    vi.mocked(copyImage).mockImplementationOnce(() => {
      throw new Error("canvas");
    });
    await user.click(screen.getByRole("button", { name: "Capture page" }));
    expect(screen.getByText(/Couldn’t capture that frame/)).toBeVisible();
    expect(onCapture).not.toHaveBeenCalled();
  });
});
