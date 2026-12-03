import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { useUploadPattern } from "../../api/queries";
import { PatternScanner } from "./PatternScanner";

vi.mock("../../api/queries", () => ({ useUploadPattern: vi.fn() }));
vi.mock("./ScannerDialog", () => ({
  default: ({ onFinish }: { onFinish: (file: File, title: string) => Promise<void> }) => (
    <button
      type="button"
      onClick={() => {
        void onFinish(new File(["%PDF"], "scan.pdf", { type: "application/pdf" }), "My scan").catch(
          () => undefined,
        );
      }}
    >
      Finish example scan
    </button>
  ),
}));

const onClose = vi.fn();
const mutateAsync = vi.fn();

function LocationResult() {
  const location = useLocation();
  const state = location.state as { added?: string } | null;
  return <p>Library received: {state?.added ?? "none"}</p>;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={["/scan"]}>
      <Routes>
        <Route path="/scan" element={<PatternScanner onClose={onClose} />} />
        <Route path="/patterns" element={<LocationResult />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("scanner upload integration", () => {
  it("uploads one generated PDF and navigates to the library with its saved title", async () => {
    vi.clearAllMocks();
    mutateAsync.mockResolvedValue({ title: "My scan" });
    vi.mocked(useUploadPattern).mockReturnValue({ mutateAsync } as unknown as ReturnType<
      typeof useUploadPattern
    >);
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Finish example scan" }));
    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({
        title: "My scan",
        files: [expect.objectContaining({ name: "scan.pdf", type: "application/pdf" })],
        designer: "",
        designerTags: [],
        kind: "pattern",
        kindName: "",
      });
    });
    expect(await screen.findByText("Library received: My scan")).toBeVisible();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not close the scanner or navigate if the upload fails", async () => {
    vi.clearAllMocks();
    mutateAsync.mockRejectedValue(new Error("offline"));
    vi.mocked(useUploadPattern).mockReturnValue({ mutateAsync } as unknown as ReturnType<
      typeof useUploadPattern
    >);
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Finish example scan" }));
    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledOnce();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(/Library received/)).not.toBeInTheDocument();
  });
});
