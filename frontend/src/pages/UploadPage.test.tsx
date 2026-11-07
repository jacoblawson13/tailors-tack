import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

const pdf = (name = "chloe.pdf", content = "%PDF-1.7 test") =>
  new File([content], name, { type: "application/pdf" });

function withSize(file: File, size: number): File {
  Object.defineProperty(file, "size", { value: size });
  return file;
}

interface Values {
  title?: string;
  designer?: string;
  designerTags?: string[];
  file?: File | null;
}

async function fillAndSubmit({
  title = "Chloe",
  designer = "",
  designerTags = [],
  file = pdf(),
}: Values) {
  // applyAccept: false lets tests pick non-PDF files, as a user can on some devices.
  const user = userEvent.setup({ applyAccept: false });
  if (title) await user.type(screen.getByLabelText("Title"), title);
  if (designer) await user.type(screen.getByLabelText("Designer (optional)"), designer);
  for (const tag of designerTags) {
    if (screen.queryByRole("checkbox", { name: tag })) {
      await user.click(screen.getByRole("checkbox", { name: tag }));
    } else {
      await user.type(screen.getByLabelText("Custom Designer Tag"), tag);
      await user.click(screen.getByRole("button", { name: "Add tag" }));
    }
  }
  if (file) await user.upload(screen.getByLabelText("PDF file"), file);
  await user.click(screen.getByRole("button", { name: "Upload PDF" }));
}

async function openPage() {
  seedUser();
  renderRoute("/patterns/new");
  await screen.findByRole("heading", { name: "Add a PDF" });
}

describe("Upload page", () => {
  it("organizes the upload form into clear steps without changing its fields", async () => {
    await openPage();
    expect(screen.getByRole("heading", { name: "Document details" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Choose your PDF" })).toBeVisible();
    expect(screen.getByLabelText("PDF file")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload PDF" })).toBeEnabled();
    expect(screen.getByRole("heading", { name: "Add a PDF" })).toHaveClass("text-2xl");
    expect(
      screen.queryByRole("heading", { name: "Keep every piece together." }),
    ).not.toBeInTheDocument();
  });

  it("offers saved tags beyond the first API page", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (!pattern) throw new Error("Missing seeded pattern");
    pattern.designer_tags = Array.from(
      { length: 101 },
      (_, i) => "Saved " + String(i).padStart(3, "0"),
    );
    renderRoute("/patterns/new");
    expect(await screen.findByRole("checkbox", { name: "Saved 100" })).toBeVisible();
  });

  it("offers saved custom Designer Tags for reuse", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (pattern) pattern.designer_tags = ["Handmade"];
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Add a PDF" });

    expect(await screen.findByRole("checkbox", { name: "Handmade" })).toBeVisible();
  });

  it("associates custom tag validation with its input", async () => {
    await openPage();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Add tag" }));

    const input = screen.getByLabelText("Custom Designer Tag");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Enter a Designer Tag.");
  });

  it("uploads a pattern and shows it in the library", async () => {
    await openPage();

    await fillAndSubmit({
      title: "Chloe",
      designer: "Made for Mermaids",
      designerTags: ["Bridal", "Made by Me"],
    });

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
    // The library may still be loading, so there can be two status messages; find ours.
    expect(await screen.findByText(/Added “Chloe” to your library\./)).toHaveAttribute(
      "role",
      "status",
    );
    expect(await screen.findByRole("heading", { name: "Chloe" })).toBeVisible();
    expect(screen.getByText("by Made for Mermaids")).toBeVisible();
    expect(screen.getByText("Bridal")).toBeVisible();
    expect(screen.getByText("Made by Me")).toBeVisible();
  });

  it("works without a designer", async () => {
    await openPage();

    await fillAndSubmit({ title: "Mystery Hat" });

    expect(await screen.findByRole("heading", { name: "Mystery Hat" })).toBeVisible();
    expect(screen.getByText("Designer not listed")).toBeVisible();
  });

  it("shows that the upload is in progress and prevents double submits", async () => {
    server.use(
      http.post("*/api/v1/patterns", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    await openPage();

    await fillAndSubmit({});

    expect(await screen.findByRole("status")).toHaveTextContent("Uploading…");
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
  });

  it.each([
    ["", "Enter a title."],
    ["x".repeat(201), "Title must be 200 characters or fewer."],
  ])("rejects title of length %#, with the message on the title input", async (title, message) => {
    await openPage();

    await fillAndSubmit({ title });

    const input = screen.getByLabelText("Title");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(input).toHaveFocus();
  });

  it("rejects an over-long designer, with the message on the designer input", async () => {
    await openPage();

    await fillAndSubmit({ designer: "d".repeat(201) });

    const input = screen.getByLabelText("Designer (optional)");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(
      expect.stringContaining("Designer must be 200 characters or fewer."),
    );
  });

  it.each([
    ["no file", null, "Choose a PDF file."],
    [
      "a photo",
      new File(["x"], "photo.jpg", { type: "image/jpeg" }),
      "That file is not a PDF. Choose a PDF file.",
    ],
    [
      "a file over 100 MB",
      withSize(pdf("huge.pdf"), 100 * 1024 * 1024 + 1),
      "PDFs can be at most 100 MB.",
    ],
  ])("rejects %s, with the message on the file input", async (_case, file, message) => {
    await openPage();

    await fillAndSubmit({ file });

    const input = screen.getByLabelText("PDF file");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
  });

  it("accepts a PDF of exactly 100 MB", async () => {
    await openPage();

    await fillAndSubmit({ file: withSize(pdf("exact.pdf"), 100 * 1024 * 1024) });

    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
  });

  it("puts a duplicate title (409) on the title input", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id); // creates "Pattern 1"
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Add a PDF" });

    await fillAndSubmit({ title: "Pattern 1" });

    const input = screen.getByLabelText("Title");
    await vi.waitFor(() => {
      expect(input).toHaveAccessibleDescription(
        expect.stringContaining(
          "You already have a pattern called 'Pattern 1'. Choose a different title.",
        ),
      );
    });
    expect(input).toBeInvalid();
    expect(input).toHaveFocus();
  });

  it.each([
    [422, "not_a_pdf", "That file is not a PDF. Choose a PDF file."],
    [413, "file_too_large", "PDFs can be at most 100 MB."],
  ])("puts a server %i %s on the file input", async (status, code, detail) => {
    server.use(http.post("*/api/v1/patterns", () => error(status, code, detail)));
    await openPage();

    await fillAndSubmit({});

    const input = screen.getByLabelText("PDF file");
    await vi.waitFor(() => {
      expect(input).toHaveAccessibleDescription(expect.stringContaining(detail));
    });
  });

  it("shows a connection problem at the top of the form", async () => {
    server.use(http.post("*/api/v1/patterns", () => HttpResponse.error()));
    await openPage();

    await fillAndSubmit({});

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn’t reach Tailor’s Tack. Check your connection and try again.",
    );
  });
});

describe("unfinished upload session restoration", () => {
  it("restores the same account's title, designer, tags, custom input, and selected PDF after sign-out", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Add a PDF" });

    await user.type(screen.getByLabelText("Title"), "Restorable Coat");
    await user.type(screen.getByLabelText("Designer (optional)"), "Coat Studio");
    await user.click(screen.getByRole("checkbox", { name: "Formal" }));
    await user.type(screen.getByLabelText("Custom Designer Tag"), "draft-tag");
    await user.upload(screen.getByLabelText("PDF file"), pdf("resume.pdf"));

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), "knit2purl2!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Add a PDF" })).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("Restorable Coat");
    expect(screen.getByLabelText("Designer (optional)")).toHaveValue("Coat Studio");
    expect(screen.getByRole("checkbox", { name: "Formal" })).toBeChecked();
    expect(screen.getByLabelText("Custom Designer Tag")).toHaveValue("draft-tag");
    // Re-submit without choosing the PDF again: this proves the actual File survived,
    // not merely the displayed filename.
    await user.click(screen.getByRole("button", { name: "Upload PDF" }));
    expect(await screen.findByRole("heading", { name: "Restorable Coat" })).toBeVisible();
  });

  it("never reveals a previous account's unfinished upload when a different account signs in", async () => {
    seedUser();
    seedUser({ signedIn: false, username: "different_reader" });
    const user = userEvent.setup();
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Add a PDF" });
    await user.type(screen.getByLabelText("Title"), "Private unfinished upload");
    await user.upload(screen.getByLabelText("PDF file"), pdf("private.pdf"));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Username or email"), "different_reader");
    await user.type(screen.getByLabelText("Password"), "knit2purl2!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "My library" })).toBeVisible();
    const addPatternLink = screen.getAllByRole("link", { name: "Add PDF" })[0];
    if (!addPatternLink) throw new Error("Add pattern link is missing.");
    await user.click(addPatternLink);
    expect(await screen.findByRole("heading", { name: "Add a PDF" })).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.queryByText("private.pdf")).not.toBeInTheDocument();
  });
});
