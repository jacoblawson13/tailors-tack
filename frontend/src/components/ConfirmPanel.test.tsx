import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ConfirmPanel } from "./ConfirmPanel";

function showConfirm(overrides: { isPending?: boolean; error?: string } = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const view = render(
    <ConfirmPanel
      message="Delete this clip permanently?"
      confirmLabel="Delete clip"
      pendingLabel="Deleting clip…"
      isPending={overrides.isPending ?? false}
      error={overrides.error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { ...view, onConfirm, onCancel };
}

describe("confirmation panel", () => {
  it("focuses Cancel, not the destructive action", () => {
    showConfirm();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByRole("group", { name: "Delete this clip permanently?" })).toBeVisible();
  });

  it("runs confirmation only when the user explicitly activates it", async () => {
    const { onConfirm, onCancel } = showConfirm();
    await userEvent.click(screen.getByRole("button", { name: "Delete clip" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels on Escape when not saving", () => {
    const { onCancel, onConfirm } = showConfirm();
    fireEvent.keyDown(screen.getByRole("group"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ignores other keys instead of accidentally canceling", () => {
    const { onCancel } = showConfirm();
    fireEvent.keyDown(screen.getByRole("group"), { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("blocks cancel, confirmation, and Escape while saving", async () => {
    const { onCancel, onConfirm } = showConfirm({ isPending: true });
    expect(screen.getByRole("button", { name: "Deleting clip…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("group"), { key: "Escape" });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows an actionable error without losing the confirmation controls", () => {
    showConfirm({ error: "The server could not delete this clip." });
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not delete this clip.");
    expect(screen.getByRole("button", { name: "Delete clip" })).toBeEnabled();
  });
});
