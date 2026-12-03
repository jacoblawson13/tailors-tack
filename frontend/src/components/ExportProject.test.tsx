// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import { exportProject } from "../api/projectExport";
import { ExportProject } from "./ExportProject";

vi.mock("../api/projectExport", () => ({ exportProject: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(exportProject).mockReset();
});

describe("Export Project", () => {
  it("keeps the action busy until the ZIP is ready and offers a native download", async () => {
    const user = userEvent.setup();
    const archive = { file: new Blob(["zip"]), filename: "Summer dress.zip" };
    let finish!: (result: typeof archive) => void;
    const pending = new Promise<typeof archive>((resolve) => {
      finish = resolve;
    });
    const createObjectURL = vi.fn(() => "blob:project-zip");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.mocked(exportProject).mockReturnValueOnce(pending);
    const view = render(<ExportProject projectId={7} />);

    await user.click(screen.getByRole("button", { name: "Export Project" }));
    const preparing = screen.getByRole<HTMLButtonElement>("button", { name: "Preparing ZIP…" });
    expect(preparing.disabled).toBe(true);
    await user.click(preparing);
    expect(exportProject).toHaveBeenCalledTimes(1);

    finish(archive);
    const save = await screen.findByRole("link", { name: "Save ZIP" });
    expect(download).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(archive.file);
    expect(save.getAttribute("download")).toBe(archive.filename);
    expect(save.getAttribute("href")).toBe("blob:project-zip");
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:project-zip");
  });

  it("names an unavailable PDF and leaves the export action available to retry", async () => {
    const user = userEvent.setup();
    vi.mocked(exportProject).mockRejectedValueOnce(
      new ApiError(
        409,
        "export_attachment_unavailable",
        "Couldn’t export “dress.pdf”. Please try again.",
      ),
    );
    render(<ExportProject projectId={7} />);
    await user.click(screen.getByRole("button", { name: "Export Project" }));
    expect((await screen.findByRole("alert")).textContent).toContain("dress.pdf");
    expect(screen.queryByRole("link", { name: "Save ZIP" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Export Project" }).disabled).toBe(
      false,
    );
  });
});
