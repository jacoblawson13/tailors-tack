import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, type Material } from "../api/client";
import { useUpdateFiledMaterials } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { PatternMaterialsEditor } from "./PatternMaterialsEditor";

vi.mock("../api/queries", () => ({ useUpdateFiledMaterials: vi.fn() }));
vi.mock("../lib/useOnlineStatus", () => ({ useOnlineStatus: vi.fn() }));

const materials: Material[] = [
  { id: 10, position: 0, name: "Linen", quantity: "2", unit: "m" },
  { id: 11, position: 1, name: "Buttons", quantity: null, unit: null },
];

const mutate = vi.fn();

function mount(props: { notes?: string; items?: Material[] } = {}) {
  return render(
    <PatternMaterialsEditor
      patternId={42}
      projectId={7}
      projectName="Blue coat"
      materialNotes={props.notes ?? "Prewash fabric"}
      materials={props.items ?? materials}
    />,
  );
}

describe("project-specific pattern materials editor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useOnlineStatus).mockReturnValue(true);
    mutate.mockImplementation((_payload, options: { onSuccess: () => void }) => {
      options.onSuccess();
    });
    vi.mocked(useUpdateFiledMaterials).mockReturnValue({
      mutate,
      isError: false,
      isPending: false,
      error: null,
    } as unknown as ReturnType<typeof useUpdateFiledMaterials>);
  });

  it("shows materials and notes only for its own project before editing", () => {
    mount();
    const section = screen.getByRole("region", { name: "Materials for Blue coat" });
    expect(within(section).getByText(/Linen — 2 m/)).toBeVisible();
    expect(within(section).getByText("Buttons")).toBeVisible();
    expect(within(section).getByText("Prewash fabric")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save materials" })).not.toBeInTheDocument();
  });

  it("displays an informative empty state while online or offline", () => {
    mount({ notes: "", items: [] });
    expect(screen.getByText("No materials recorded.")).toBeVisible();
  });

  it("prevents editing offline while leaving saved materials readable", () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false);
    mount();
    expect(screen.getByText("Materials are read-only while offline.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit materials" })).not.toBeInTheDocument();
    expect(screen.getByText(/Linen — 2 m/)).toBeVisible();
  });

  it("saves edited names, optional quantity/unit, and notes with the correct project and PDF IDs", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    const names = screen.getAllByRole("textbox", { name: "Material name" });
    fireEvent.change(names[0] as HTMLInputElement, { target: { value: "  Wool  " } });
    const quantities = screen.getAllByRole("textbox", { name: "Quantity (optional)" });
    fireEvent.change(quantities[0] as HTMLInputElement, { target: { value: " 3 " } });
    const units = screen.getAllByRole("textbox", { name: "Unit (optional)" });
    fireEvent.change(units[1] as HTMLInputElement, { target: { value: " " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Material notes" }), {
      target: { value: "Updated for this make" },
    });
    await user.click(screen.getByRole("button", { name: "Save materials" }));
    expect(mutate).toHaveBeenCalledWith(
      {
        patternId: 42,
        projectId: 7,
        materialNotes: "Updated for this make",
        materials: [
          { name: "Wool", quantity: "3", unit: "m" },
          { name: "Buttons", quantity: null, unit: null },
        ],
      },
      expect.objectContaining({ onSuccess: expect.any(Function) as () => void }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Materials saved.");
  });

  it("does not submit nameless materials and tells the user how to fix them", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    fireEvent.change(
      screen.getAllByRole("textbox", { name: "Material name" })[0] as HTMLInputElement,
      {
        target: { value: " " },
      },
    );
    fireEvent.submit(
      screen.getByRole("button", { name: "Save materials" }).closest("form") as HTMLFormElement,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name for every material");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("allows adding, removing, and reordering materials independently of other projects", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    await user.click(screen.getByRole("button", { name: "Add material" }));
    expect(screen.getAllByRole("textbox", { name: "Material name" })).toHaveLength(3);
    const last = screen.getAllByRole("textbox", { name: "Material name" })[2] as HTMLInputElement;
    fireEvent.change(last, { target: { value: "Thread" } });
    const rows = screen.getAllByRole("listitem");
    await user.click(within(rows[2] as HTMLElement).getByRole("button", { name: "Move up" }));
    await user.click(screen.getByRole("button", { name: "Save materials" }));
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        materials: [
          expect.objectContaining({ name: "Linen" }),
          expect.objectContaining({ name: "Thread" }),
          expect.objectContaining({ name: "Buttons" }),
        ],
      }),
      expect.any(Object),
    );
  });

  it("can remove the only material and save an empty materials list", async () => {
    const user = userEvent.setup();
    mount({ items: [materials[0] as Material] });
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Save materials" }));
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ materials: [] }),
      expect.any(Object),
    );
  });

  it("cancels a draft and restores original notes and materials without a write", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    fireEvent.change(
      screen.getAllByRole("textbox", { name: "Material name" })[0] as HTMLInputElement,
      {
        target: { value: "Discard this" },
      },
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Material notes" }), {
      target: { value: "Throw this away" },
    });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mutate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    expect(screen.getAllByRole("textbox", { name: "Material name" })[0]).toHaveValue("Linen");
    expect(screen.getByRole("textbox", { name: "Material notes" })).toHaveValue("Prewash fabric");
  });

  it("shows an API failure without closing the edit form or discarding edits", async () => {
    vi.mocked(useUpdateFiledMaterials).mockReturnValue({
      mutate: vi.fn(),
      isError: true,
      isPending: false,
      error: new ApiError(503, "offline", "Try again soon."),
    } as unknown as ReturnType<typeof useUpdateFiledMaterials>);
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Try again soon.");
    expect(screen.getByRole("textbox", { name: "Material notes" })).toHaveValue("Prewash fabric");
  });

  it("disables save/cancel while a save request is already pending", async () => {
    vi.mocked(useUpdateFiledMaterials).mockReturnValue({
      mutate: vi.fn(),
      isError: false,
      isPending: true,
      error: null,
    } as unknown as ReturnType<typeof useUpdateFiledMaterials>);
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit materials" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await waitFor(() => {
      expect(mutate).not.toHaveBeenCalled();
    });
  });
});
