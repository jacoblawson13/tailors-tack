import { render, screen, within } from "@testing-library/react";
import type { SyntheticEvent } from "react";
import userEvent from "@testing-library/user-event";

import { DESIGNER_TAG_PRESETS, DesignerTagsField } from "./DesignerTagsField";

describe("Designer Tags field", () => {
  it("shows the supplied presets and removes saved tags that duplicate them regardless of case", () => {
    render(
      <DesignerTagsField
        value={["casual"]}
        onChange={vi.fn()}
        savedTags={["CASUAL", "Slow fashion", "Weekend"]}
      />,
    );
    expect(screen.getAllByRole("checkbox", { name: /casual/i })).toHaveLength(1);
    expect(screen.getAllByRole("checkbox", { name: /weekend/i })).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "Slow fashion" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Casual" })).toBeChecked();
    expect(screen.getAllByRole("checkbox")).toHaveLength(DESIGNER_TAG_PRESETS.length + 1);
  });

  it("selects an unchecked preset without losing the current selection", async () => {
    const onChange = vi.fn();
    render(<DesignerTagsField value={["Casual"]} onChange={onChange} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Bridal" }));
    expect(onChange).toHaveBeenCalledWith(["Casual", "Bridal"]);
  });

  it("unchecks a tag case-insensitively", async () => {
    const onChange = vi.fn();
    render(<DesignerTagsField value={["CASUAL", "Workwear"]} onChange={onChange} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Casual" }));
    expect(onChange).toHaveBeenCalledWith(["Workwear"]);
  });

  it("trims a custom tag, adds it, and clears the locally managed input", async () => {
    const onChange = vi.fn();
    render(<DesignerTagsField value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox", { name: "Custom Designer Tag" });
    await userEvent.type(input, "  Slow fashion  ");
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(onChange).toHaveBeenCalledWith(["Slow fashion"]);
    expect(input).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("supports Enter without submitting the surrounding form", async () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn<(event: SyntheticEvent<HTMLFormElement>) => void>((event) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <DesignerTagsField value={[]} onChange={onChange} />
      </form>,
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Custom Designer Tag" }),
      "Special{enter}",
    );
    expect(onChange).toHaveBeenCalledWith(["Special"]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("explains an empty custom tag and clears the error when the user edits", async () => {
    render(<DesignerTagsField value={[]} onChange={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "Custom Designer Tag" });
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(input).toHaveAccessibleDescription("Enter a Designer Tag.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(input, "New");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rejects case-insensitive duplicate custom tags without changing selection", async () => {
    const onChange = vi.fn();
    render(<DesignerTagsField value={["Couture"]} onChange={onChange} />);
    await userEvent.type(
      screen.getByRole("textbox", { name: "Custom Designer Tag" }),
      "  COUTURE  ",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(screen.getByRole("alert")).toHaveTextContent("already selected");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("allows removal from selected chips as well as checkboxes", async () => {
    const onChange = vi.fn();
    render(<DesignerTagsField value={["Bridal", "Custom"]} onChange={onChange} />);
    const selected = screen.getByRole("list", { name: "Selected Designer Tags" });
    await userEvent.click(within(selected).getByRole("button", { name: "Remove Bridal" }));
    expect(onChange).toHaveBeenCalledWith(["Custom"]);
  });

  it("keeps controlled custom text under its owner's control", async () => {
    const onChange = vi.fn();
    const onCustomTagChange = vi.fn();
    render(
      <DesignerTagsField
        value={["Bridal"]}
        onChange={onChange}
        customTagValue="Special"
        onCustomTagChange={onCustomTagChange}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(onChange).toHaveBeenCalledWith(["Bridal", "Special"]);
    expect(onCustomTagChange).toHaveBeenCalledWith("");
  });

  it("disables every selection and custom action while the containing form saves", () => {
    render(<DesignerTagsField value={["Bridal"]} onChange={vi.fn()} disabled />);
    expect(
      screen.getAllByRole("checkbox").every((checkbox) => checkbox.hasAttribute("disabled")),
    ).toBe(true);
    expect(screen.getByRole("textbox", { name: "Custom Designer Tag" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add tag" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove Bridal" })).toBeDisabled();
  });
});
