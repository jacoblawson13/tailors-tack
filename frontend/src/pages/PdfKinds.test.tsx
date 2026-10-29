import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

// Product owner, 2026-10-29: one make often needs several PDFs (the pattern, its
// instructions, sometimes a projector file), so each upload says what it is.

const pdf = () => new File(["%PDF-1.7 test"], "steps.pdf", { type: "application/pdf" });

describe("Saying what a PDF is", () => {
  it("starts on Pattern, uploads it as Instructions, and labels it in the library", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    const what = await screen.findByRole("group", { name: "What is this?" });
    expect(within(what).getByRole("radio", { name: "Pattern" })).toBeChecked();
    expect(
      within(what)
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")?.textContent),
    ).toEqual(["Pattern", "Instructions", "Projector file", "Other"]);

    await user.click(within(what).getByRole("radio", { name: "Instructions" }));
    await user.type(screen.getByLabelText("Title"), "Chloe instructions");
    await user.upload(screen.getByLabelText("PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload PDF" }));

    const row = (await screen.findByRole("heading", { name: "Chloe instructions" })).closest("li");
    if (!row) throw new Error("The new PDF is not in a list item.");
    expect(within(row).getByText("Instructions")).toBeVisible();
    expect(fake.patterns.map((p) => [p.title, p.kind])).toEqual([
      ["Chloe instructions", "instructions"],
    ]);
  });

  it("uploads a PDF straight into a folder and comes back to it, labelled", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const folder = seedOwnProject(owner.id, { name: "Chloe for Fall" });
    seedFiled(folder.id, 2, "12");
    const user = userEvent.setup();
    renderRoute(`/projects/${String(folder.id)}`);

    await user.click(await screen.findByRole("link", { name: "Upload a PDF here" }));
    expect(await screen.findByRole("heading", { name: "Add a PDF" })).toBeVisible();
    expect(await screen.findByRole("checkbox", { name: "Chloe for Fall" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Projector file" }));
    await user.type(screen.getByLabelText("Title"), "Chloe projector");
    await user.upload(screen.getByLabelText("PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload PDF" }));

    const files = await screen.findByRole("list", { name: "Files" });
    const tile = (await within(files).findByText("Chloe projector")).closest("li");
    if (!tile) throw new Error("The new PDF is not in a tile.");
    expect(within(tile).getByText("Projector file")).toBeVisible();
    const older = within(files).getByText("Pattern 1").closest("li");
    if (!older) throw new Error("The filed pattern is not in a tile.");
    expect(within(older).getByText("Pattern", { exact: true })).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: "Chloe for Fall" })).toBeVisible();
  });

  it("changes what a PDF is from Edit details", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const user = userEvent.setup();
    renderRoute("/patterns/2");

    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit “Pattern 1”" });
    expect(within(dialog).getByRole("radio", { name: "Pattern" })).toBeChecked();
    await user.click(within(dialog).getByRole("radio", { name: "Instructions" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved “Pattern 1”.")).toHaveFocus();
    expect(screen.getByText("Instructions")).toBeVisible();
    expect(fake.patterns[0]?.kind).toBe("instructions");
  });
});
