import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Dialog } from "./Dialog";

const onClose = vi.fn();

function Host({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open settings
      </button>
      {open && (
        <Dialog
          title="Edit materials"
          busy={busy}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        >
          <button type="button">First control</button>
          <input aria-label="Notes" />
          <button type="button">Last control</button>
        </Dialog>
      )}
    </>
  );
}

describe("shared accessible dialog", () => {
  it("opens above the page, focuses the title, and restores the opener on Escape", async () => {
    onClose.mockClear();
    const user = userEvent.setup();
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Open settings" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Edit materials" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("heading", { name: "Edit materials" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("cycles keyboard focus from the last control to the first", async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole("button", { name: "Open settings" }));
    const dialog = screen.getByRole("dialog");
    const last = screen.getByRole("button", { name: "Last control" });
    last.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(screen.getByRole("button", { name: "First control" })).toHaveFocus();
  });

  it("wraps Shift+Tab from the title back to the last control", async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole("button", { name: "Open settings" }));
    const dialog = screen.getByRole("dialog");
    expect(screen.getByRole("heading", { name: "Edit materials" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Last control" })).toHaveFocus();
  });

  it("ignores Escape while busy and leaves all existing controls in place", async () => {
    onClose.mockClear();
    const user = userEvent.setup();
    render(<Host busy />);
    await user.click(screen.getByRole("button", { name: "Open settings" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Edit materials" })).toBeVisible();
  });
});
