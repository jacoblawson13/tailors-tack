import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { FileField } from "./FileField";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PDF file field", () => {
  it("labels the file picker and restricts it to PDFs", () => {
    render(<FileField label="Pattern PDF" onChange={vi.fn()} />);
    expect(screen.getByLabelText("Pattern PDF")).toHaveAttribute("accept", "application/pdf,.pdf");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("connects both its hint and validation error to the input", () => {
    render(
      <FileField
        label="Pattern PDF"
        hint="Upload a PDF only."
        error="Choose a PDF first."
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByLabelText("Pattern PDF");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Upload a PDF only. Error:Choose a PDF first.");
  });

  it("reports the selected PDF to the form", async () => {
    const onChange = vi.fn();
    render(<FileField label="Pattern PDF" onChange={onChange} />);
    const pdf = new File(["%PDF-1.4"], "pattern.pdf", { type: "application/pdf" });
    await userEvent.upload(screen.getByLabelText("Pattern PDF"), pdf);
    expect(onChange).toHaveBeenCalledWith(pdf);
  });

  it("retains the selected filename when the browser cannot rebuild its file picker", () => {
    vi.stubGlobal("DataTransfer", undefined);
    const pdf = new File(["%PDF-1.4"], "saved-draft.pdf", { type: "application/pdf" });
    render(<FileField label="Pattern PDF" selectedFile={pdf} onChange={vi.fn()} />);
    expect(screen.getByRole("note")).toHaveTextContent("Selected PDF retained: saved-draft.pdf");
  });

  it("does not show a retained-file message when there is no selected file", () => {
    vi.stubGlobal("DataTransfer", undefined);
    render(<FileField label="Pattern PDF" selectedFile={null} onChange={vi.fn()} />);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
