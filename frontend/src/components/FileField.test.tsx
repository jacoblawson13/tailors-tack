import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { FileField } from "./FileField";

const ACCEPT = "application/pdf,.pdf,image/jpeg,.jpg";

afterEach(() => {
  vi.unstubAllGlobals();
});

const pdf = (name = "pattern.pdf") => new File(["%PDF-1.4"], name, { type: "application/pdf" });
const jpg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

describe("file field", () => {
  it("labels the file picker and offers only the given file types", () => {
    render(<FileField label="PDF or photos" accept={ACCEPT} onChange={vi.fn()} />);
    const input = screen.getByLabelText("PDF or photos");
    expect(input).toHaveAttribute("accept", ACCEPT);
    expect(input).not.toHaveAttribute("multiple");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("connects both its hint and validation error to the input", () => {
    render(
      <FileField
        label="PDF or photos"
        accept={ACCEPT}
        hint="Upload a PDF only."
        error="Choose a PDF first."
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByLabelText("PDF or photos");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Upload a PDF only. Error:Choose a PDF first.");
  });

  it("reports the selected file to the form", async () => {
    const onChange = vi.fn();
    render(<FileField label="PDF or photos" accept={ACCEPT} onChange={onChange} />);
    const file = pdf();
    await userEvent.upload(screen.getByLabelText("PDF or photos"), file);
    expect(onChange).toHaveBeenCalledWith([file]);
  });

  it("reports several chosen files, in the order chosen, when several are allowed", async () => {
    const onChange = vi.fn();
    render(<FileField label="PDF or photos" accept={ACCEPT} multiple onChange={onChange} />);
    const photos = [jpg("front.jpg"), jpg("back.jpg")];
    await userEvent.upload(screen.getByLabelText("PDF or photos"), photos);
    expect(onChange).toHaveBeenCalledWith(photos);
  });

  it("lists several chosen files in page order", () => {
    render(
      <FileField
        label="PDF or photos"
        accept={ACCEPT}
        multiple
        selectedFiles={[jpg("front.jpg"), jpg("back.jpg"), jpg("sleeve.jpg")]}
        onChange={vi.fn()}
      />,
    );
    const list = screen.getByRole("list", { name: /3 files chosen.*in this order/ });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["front.jpg", "back.jpg", "sleeve.jpg"]);
  });

  it("shows no page order for a single file", () => {
    render(
      <FileField
        label="PDF or photos"
        accept={ACCEPT}
        selectedFiles={[pdf()]}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("retains the selected filename when the browser cannot rebuild its file picker", () => {
    vi.stubGlobal("DataTransfer", undefined);
    render(
      <FileField
        label="PDF or photos"
        accept={ACCEPT}
        selectedFiles={[pdf("saved-draft.pdf")]}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("note")).toHaveTextContent("Selected file retained: saved-draft.pdf");
  });

  it("does not show a retained-file message when there is no selected file", () => {
    vi.stubGlobal("DataTransfer", undefined);
    render(
      <FileField label="PDF or photos" accept={ACCEPT} selectedFiles={[]} onChange={vi.fn()} />,
    );
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
