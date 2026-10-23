import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ApiError } from "../api/client";
import { seedClip } from "../test/handlers";
import { useUpdateClipTags } from "../api/queries";
import { ClipTagsEditor } from "./ClipTagsEditor";

vi.mock("../api/queries", () => ({ useUpdateClipTags: vi.fn() }));

type SaveVariables = { clipId: number; tags: string[] };
type SaveOptions = { onSuccess?: () => void };

const mutate = vi.fn<(variables: SaveVariables, options?: SaveOptions) => void>();

function showEditor(
  options: {
    tags?: string[];
    onDone?: () => void;
    isPending?: boolean;
    isError?: boolean;
    isSuccess?: boolean;
  } = {},
) {
  const clip = seedClip(12, { tags: options.tags ?? ["Yardage"] });
  vi.mocked(useUpdateClipTags).mockReturnValue({
    mutate,
    isPending: options.isPending ?? false,
    isError: options.isError ?? false,
    isSuccess: options.isSuccess ?? false,
    error: options.isError ? new ApiError(503, "save_failed", "Cannot save tags") : null,
  } as unknown as ReturnType<typeof useUpdateClipTags>);
  render(<ClipTagsEditor clip={clip} onDone={options.onDone} />);
  return clip;
}

beforeEach(() => {
  mutate.mockReset();
});

describe("clip tag editor", () => {
  it("requires text before adding a tag and links the error to the input", async () => {
    showEditor();
    const input = screen.getByRole("textbox", { name: "Clip tag" });
    await userEvent.click(screen.getByRole("button", { name: "Add clip tag" }));
    expect(input).toHaveAccessibleDescription(/Enter a clip tag/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("rejects existing clip tags without regard to case", async () => {
    showEditor();
    const input = screen.getByRole("textbox", { name: "Clip tag" });
    await userEvent.type(input, "  YARDAGE  ");
    await userEvent.click(screen.getByRole("button", { name: "Add clip tag" }));
    expect(screen.getByRole("alert")).toHaveTextContent("already selected");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("adds a trimmed tag when Enter is pressed, without submitting the form", async () => {
    showEditor();
    const input = screen.getByRole("textbox", { name: "Clip tag" });
    await userEvent.type(input, "  Sizing  {enter}");
    expect(screen.getByRole("button", { name: "Remove clip tag Sizing" })).toBeVisible();
    expect(input).toHaveValue("");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("includes a newly typed tag when Save is pressed before Add", async () => {
    const clip = showEditor();
    await userEvent.type(screen.getByRole("textbox", { name: "Clip tag" }), "  Instructions  ");
    await userEvent.click(screen.getByRole("button", { name: "Save clip tags" }));
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      clipId: clip.id,
      tags: ["Yardage", "Instructions"],
    });
    expect(typeof mutate.mock.calls[0]?.[1]?.onSuccess).toBe("function");
  });

  it("does not duplicate an existing tag when saving directly", async () => {
    const clip = showEditor();
    await userEvent.type(screen.getByRole("textbox", { name: "Clip tag" }), "  yardage  ");
    await userEvent.click(screen.getByRole("button", { name: "Save clip tags" }));
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0]?.[0]).toEqual({ clipId: clip.id, tags: ["Yardage"] });
  });

  it("saves the current tags after removing one", async () => {
    const clip = showEditor({ tags: ["Yardage", "Sizing"] });
    await userEvent.click(screen.getByRole("button", { name: "Remove clip tag Yardage" }));
    await userEvent.click(screen.getByRole("button", { name: "Save clip tags" }));
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0]?.[0]).toEqual({ clipId: clip.id, tags: ["Sizing"] });
  });

  it("calls its completion handler after a successful save", async () => {
    const onDone = vi.fn();
    showEditor({ onDone });
    mutate.mockImplementation((variables, options) => {
      expect(variables.tags).toEqual(["Yardage"]);
      options?.onSuccess?.();
    });
    await userEvent.click(screen.getByRole("button", { name: "Save clip tags" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("shows a saved status when used without a completion handler", () => {
    showEditor({ isSuccess: true });
    expect(screen.getByRole("status")).toHaveTextContent("Clip tags saved.");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("shows server errors while preserving editable selections", () => {
    showEditor({ isError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Cannot save tags");
    expect(screen.getByRole("button", { name: "Remove clip tag Yardage" })).toBeEnabled();
  });

  it("disables changing tags and saving while a mutation is pending", () => {
    showEditor({ isPending: true, onDone: vi.fn() });
    expect(screen.getByRole("textbox", { name: "Clip tag" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add clip tag" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove clip tag Yardage" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  it("clears a validation error after the user edits the tag", async () => {
    showEditor();
    const input = screen.getByRole("textbox", { name: "Clip tag" });
    await userEvent.click(screen.getByRole("button", { name: "Add clip tag" }));
    expect(screen.getByRole("alert")).toBeVisible();
    await userEvent.type(input, "New");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
