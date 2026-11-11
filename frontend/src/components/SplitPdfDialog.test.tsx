import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";

import { createQueryClient } from "../api/queryClient";
import { fakePdf } from "../test/fakePdf";
import { server } from "../test/server";
import { SplitPdfDialog } from "./SplitPdfDialog";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

function renderSplitter(onClose = vi.fn()) {
  const file = Object.assign(new Blob(["test PDF"], { type: "application/pdf" }), {
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
  });
  const queryClient = createQueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <SplitPdfDialog patternId={42} title="Sleeve Pattern" file={file} onClose={onClose} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return onClose;
}

beforeEach(() => {
  fakePdf.pageCount = 10;
  fakePdf.failToOpen = false;
});

describe("Split PDF dialog", () => {
  it("previews split points and submits Keep Original without changing the source", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    server.use(
      http.post("*/api/v1/patterns/:patternId/split", async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(
          {
            original_replaced: false,
            outputs: [
              { id: 50, title: "Sleeve Pattern — Pages 1-3", start: 1, end: 3 },
              { id: 51, title: "Sleeve Pattern — Pages 4-7", start: 4, end: 7 },
              { id: 52, title: "Sleeve Pattern — Pages 8-10", start: 8, end: 10 },
            ],
          },
          { status: 201 },
        );
      }),
    );
    const close = renderSplitter();
    expect(await screen.findByText("10 pages in the original PDF.")).toBeVisible();
    await user.type(screen.getByLabelText(/Split after pages/), "3, 7");
    const preview = screen.getByLabelText("Resulting PDFs");
    expect(within(preview).getByText("Sleeve Pattern — Pages 1-3")).toBeVisible();
    expect(within(preview).getByText("Sleeve Pattern — Pages 4-7")).toBeVisible();
    expect(within(preview).getByText("Sleeve Pattern — Pages 8-10")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Create split PDFs" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Created 3 independent PDFs");
    expect(sent).toEqual({ mode: "keep", split_after: [3, 7] });
    expect(screen.queryByText(/original is in Recently Deleted/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sleeve Pattern — Pages 4-7" })).toHaveAttribute(
      "href",
      "/patterns/51",
    );
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("submits full custom ranges for Replace Original and explains where the source went", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    server.use(
      http.post("*/api/v1/patterns/:patternId/split", async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(
          {
            original_replaced: true,
            outputs: [
              { id: 60, title: "Sleeve Pattern — Pages 1-5", start: 1, end: 5 },
              { id: 61, title: "Sleeve Pattern — Pages 6-10", start: 6, end: 10 },
            ],
          },
          { status: 201 },
        );
      }),
    );
    renderSplitter();
    await screen.findByText("10 pages in the original PDF.");
    await user.click(screen.getByRole("radio", { name: /Select custom page ranges/ }));
    await user.click(screen.getByRole("radio", { name: /Replace Original/ }));
    await user.type(screen.getByLabelText(/Page ranges/), "1-5, 6-10");
    expect(screen.getByText(/inherit the original's project sizes and materials/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Create split PDFs" }));
    expect(await screen.findByText(/original is in Recently Deleted/)).toBeVisible();
    expect(sent).toEqual({
      mode: "replace",
      ranges: [
        { start: 1, end: 5 },
        { start: 6, end: 10 },
      ],
    });
  });

  it("blocks Replace Original when custom ranges leave a gap or overlap", async () => {
    const user = userEvent.setup();
    const requests = vi.fn();
    server.use(
      http.post("*/api/v1/patterns/:patternId/split", () => {
        requests();
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderSplitter();
    await screen.findByText("10 pages in the original PDF.");
    await user.click(screen.getByRole("radio", { name: /Select custom page ranges/ }));
    await user.click(screen.getByRole("radio", { name: /Replace Original/ }));
    const input = screen.getByLabelText(/Page ranges/);
    await user.type(input, "1-4, 6-10");
    expect(screen.getByRole("alert")).toHaveTextContent(/without gaps or overlaps/);
    expect(screen.getByRole("button", { name: "Create split PDFs" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "1-6, 5-10");
    expect(screen.getByRole("alert")).toHaveTextContent(/without gaps or overlaps/);
    expect(screen.getByRole("button", { name: "Create split PDFs" })).toBeDisabled();
    expect(requests).not.toHaveBeenCalled();
  });

  it("allows overlapping Keep Original ranges and retains input after a server error", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/v1/patterns/:patternId/split", () =>
        HttpResponse.json(
          { code: "invalid_content", detail: "The source PDF cannot be split." },
          { status: 422 },
        ),
      ),
    );
    renderSplitter();
    await screen.findByText("10 pages in the original PDF.");
    await user.click(screen.getByRole("radio", { name: /Select custom page ranges/ }));
    const input = screen.getByLabelText(/Page ranges/);
    await user.type(input, "1-6, 5-10");
    expect(screen.getByLabelText("Resulting PDFs")).toHaveTextContent(
      "Sleeve Pattern — Pages 5-10",
    );
    await user.click(screen.getByRole("button", { name: "Create split PDFs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The source PDF cannot be split.");
    expect(input).toHaveValue("1-6, 5-10");
    expect(screen.getByRole("button", { name: "Create split PDFs" })).toBeEnabled();
  });

  it("disables splitting when the PDF cannot be read and lets the user close", async () => {
    fakePdf.failToOpen = true;
    const close = renderSplitter();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to read the PDF");
    expect(screen.getByRole("button", { name: "Create split PDFs" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => {
      expect(close).toHaveBeenCalledOnce();
    });
  });
});
