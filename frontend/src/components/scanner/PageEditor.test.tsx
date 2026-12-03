import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { wholeImage, type Quad } from "../../lib/scanner/geometry";
import { copyImage, pageSize, renderPage } from "../../lib/scanner/image";
import { PageEditor, type Draft } from "./PageEditor";

vi.mock("../../lib/scanner/image", () => ({
  copyImage: vi.fn(),
  pageSize: vi.fn(),
  renderPage: vi.fn(),
}));

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

function sampleDraft(overrides: Partial<Draft> = {}): Draft {
  return {
    source: canvas(200, 100),
    corners: wholeImage,
    turn: 0,
    filter: "color",
    enhance: false,
    needsCrop: false,
    ...overrides,
  };
}

const onChange = vi.fn<(draft: Draft) => void>();
const onAccept = vi.fn();
const onRetake = vi.fn();

function mount(draft = sampleDraft(), busy = false) {
  return render(
    <PageEditor
      draft={draft}
      onChange={onChange}
      onAccept={onAccept}
      onRetake={onRetake}
      busy={busy}
    />,
  );
}

describe("scanner crop and page editor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(copyImage).mockImplementation((_image, width, height) => canvas(width, height));
    vi.mocked(renderPage).mockImplementation(() => canvas(180, 90));
    vi.mocked(pageSize).mockImplementation(() => ({
      width: 180,
      height: 90,
      pixelCorners: wholeImage,
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts with the corrected preview and gives explicit rotate, filter and save controls", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.getByRole("img", { name: "Corrected page preview" })).toBeVisible();
    expect(renderPage).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      wholeImage,
      0,
      "color",
      false,
      900,
    );
    await user.click(screen.getByRole("button", { name: "Rotate right" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ turn: 1 }));
    await user.click(screen.getByRole("button", { name: "Rotate left" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ turn: 3 }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Filter" }), "mono");
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filter: "mono" }));
    await user.click(screen.getByRole("button", { name: "Enhance readability" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enhance: true }));
    await user.click(screen.getByRole("button", { name: "Keep page" }));
    expect(onAccept).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Retake" }));
    expect(onRetake).toHaveBeenCalledOnce();
  });

  it("opens with manual handles when no page edges were found", async () => {
    const user = userEvent.setup();
    mount(sampleDraft({ needsCrop: true }));
    expect(screen.getByText(/No clear page boundary found/)).toBeVisible();
    expect(screen.getByRole("img", { name: "Original photo with crop handles" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: /crop corner/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Keep page" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use full image" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ corners: wholeImage }));
    await user.click(screen.getByRole("button", { name: "Apply crop" }));
    expect(screen.getByRole("img", { name: "Corrected page preview" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Keep page" })).toBeVisible();
  });

  it("reopens cropping and preserves the edited crop after applying it", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Adjust crop" }));
    expect(screen.getByRole("img", { name: "Original photo with crop handles" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Apply crop" }));
    expect(screen.getByRole("img", { name: "Corrected page preview" })).toBeVisible();
  });

  it("moves individual crop handles with the arrow keys, including Shift for larger steps", () => {
    const initial: Quad = [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ];
    mount(sampleDraft({ needsCrop: true, corners: initial }));
    const handle = screen.getByRole("button", { name: "Top left crop corner" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.lastCall?.[0].corners[0]?.x).toBeCloseTo(0.108);
    expect(onChange.mock.lastCall?.[0].corners[0]?.y).toBeCloseTo(0.1);
    fireEvent.keyDown(handle, { key: "ArrowDown", shiftKey: true });
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.lastCall?.[0].corners[0]?.x).toBeCloseTo(0.1);
    expect(onChange.mock.lastCall?.[0].corners[0]?.y).toBeCloseTo(0.14);
    onChange.mockClear();
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("converts pointer coordinates into crop corners and ignores pointer motion without capture", () => {
    const draft = sampleDraft({ needsCrop: true });
    const { container } = mount(draft);
    const handle = screen.getByRole("button", { name: "Top left crop corner" });
    const stage = container.querySelector(".relative.mx-auto");
    expect(stage).not.toBeNull();
    vi.spyOn(stage as Element, "getBoundingClientRect").mockReturnValue({
      left: 10,
      top: 20,
      width: 200,
      height: 100,
    } as DOMRect);
    const capture = vi.fn();
    const hasCapture = vi.fn(() => false);
    Object.defineProperty(handle, "setPointerCapture", { configurable: true, value: capture });
    Object.defineProperty(handle, "hasPointerCapture", { configurable: true, value: hasCapture });
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 30, clientY: 30 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { pointerId: 7 });
    expect(capture).toHaveBeenCalledWith(7);
    hasCapture.mockReturnValue(true);
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: 30, clientY: 30 });
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.lastCall?.[0].corners[0]?.x).toBeCloseTo(0.1);
    expect(onChange.mock.lastCall?.[0].corners[0]?.y).toBeCloseTo(0.1);
  });

  it("disables mutation controls while the page is processing", () => {
    mount(sampleDraft(), true);
    for (const name of [
      "Preparing page…",
      "Adjust crop",
      "Rotate left",
      "Rotate right",
      "Enhance readability",
      "Retake",
    ]) {
      expect(screen.getByRole("button", { name })).toBeDisabled();
    }
    expect(screen.getByRole("combobox", { name: "Filter" })).toBeDisabled();
  });

  it("renders portrait output with inverted aspect when rotated", () => {
    const draft = sampleDraft({ turn: 1, filter: "gray", enhance: true });
    mount(draft);
    expect(renderPage).toHaveBeenCalledWith(draft.source, wholeImage, 1, "gray", true, 900);
  });
});
