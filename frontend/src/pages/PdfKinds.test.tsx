import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { fake, seedFiled, seedOwnProject, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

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
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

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

    await user.click(await screen.findByRole("link", { name: "Upload here" }));
    expect(await screen.findByRole("heading", { name: "Upload" })).toBeVisible();
    expect(await screen.findByRole("checkbox", { name: "Chloe for Fall" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Projector file" }));
    await user.type(screen.getByLabelText("Title"), "Chloe projector");
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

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

// Jacob, 2026-10-29: choosing "Other" should let her create a new file type.
describe("Naming her own type under Other", () => {
  it("names a new type, labels the PDF with it, and offers it next time", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    const what = await screen.findByRole("group", { name: "What is this?" });
    expect(screen.queryByLabelText("Name this type")).not.toBeInTheDocument();
    await user.click(within(what).getByRole("radio", { name: "Other" }));
    const name = within(what).getByLabelText("Name this type");
    expect(name).toHaveAccessibleDescription(
      "Optional, such as Fabric chart. It is offered here next time.",
    );
    await user.type(name, "  Fabric chart ");
    await user.type(screen.getByLabelText("Title"), "Chloe fabric");
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    const row = (await screen.findByRole("heading", { name: "Chloe fabric" })).closest("li");
    if (!row) throw new Error("The new PDF is not in a list item.");
    expect(within(row).getByText("Fabric chart")).toBeVisible();
    expect(fake.patterns.map((p) => [p.kind, p.kind_name])).toEqual([["other", "Fabric chart"]]);

    const [addPdf] = screen.getAllByRole("link", { name: "Upload" });
    if (!addPdf) throw new Error("There is no Upload link.");
    await user.click(addPdf);
    const again = await screen.findByRole("group", { name: "What is this?" });
    expect(await within(again).findByRole("radio", { name: "Fabric chart" })).not.toBeChecked();
    expect(
      within(again)
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")?.textContent),
    ).toEqual(["Pattern", "Instructions", "Projector file", "Fabric chart", "Other"]);
  });

  it("files a second PDF under a type she named before", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    Object.assign(fake.patterns[0] ?? {}, { kind: "other", kind_name: "Fabric chart" });
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    await user.click(await screen.findByRole("radio", { name: "Fabric chart" }));
    expect(screen.queryByLabelText("Name this type")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Title"), "Dress fabric");
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    await screen.findByRole("heading", { name: "Dress fabric" });
    expect(fake.patterns.map((p) => [p.title, p.kind, p.kind_name])).toEqual([
      ["Pattern 1", "other", "Fabric chart"],
      ["Dress fabric", "other", "Fabric chart"],
    ]);
  });

  it("labels a filed PDF with her own type in its folder", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    Object.assign(fake.patterns[0] ?? {}, { kind: "other", kind_name: "Fabric chart" });
    const folder = seedOwnProject(owner.id, { name: "Chloe for Fall" });
    seedFiled(folder.id, 2);
    renderRoute(`/projects/${String(folder.id)}`);

    const files = await screen.findByRole("list", { name: "Files" });
    const tile = within(files).getByText("Pattern 1").closest("li");
    if (!tile) throw new Error("The filed PDF is not in a tile.");
    expect(within(tile).getByText("Fabric chart")).toBeVisible();
  });

  it("labels an unnamed Other PDF as Other", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    await user.click(await screen.findByRole("radio", { name: "Other" }));
    await user.type(screen.getByLabelText("Title"), "Something");
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    const row = (await screen.findByRole("heading", { name: "Something" })).closest("li");
    if (!row) throw new Error("The new PDF is not in a list item.");
    expect(within(row).getByText("Other")).toBeVisible();
    expect(fake.patterns.map((p) => [p.kind, p.kind_name])).toEqual([["other", null]]);
  });

  it("refuses a type name over 50 characters, next to its box", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    await user.click(await screen.findByRole("radio", { name: "Other" }));
    const name = screen.getByLabelText("Name this type");
    await user.type(name, "x".repeat(51));
    await user.type(screen.getByLabelText("Title"), "Too long");
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription(
      expect.stringContaining("Error:Type names must be 50 characters or fewer."),
    );
    expect(name).toHaveFocus();
    expect(fake.patterns).toEqual([]);
  });

  it("shows her own type in Edit details and can change it back", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    Object.assign(fake.patterns[0] ?? {}, { kind: "other", kind_name: "Fabric chart" });
    const user = userEvent.setup();
    renderRoute("/patterns/2");

    expect(await screen.findByText("Fabric chart")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Edit details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit “Pattern 1”" });
    expect(within(dialog).getByRole("radio", { name: "Fabric chart" })).toBeChecked();
    await user.click(within(dialog).getByRole("radio", { name: "Other" }));
    await user.type(within(dialog).getByLabelText("Name this type"), "Yardage");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved “Pattern 1”.")).toHaveFocus();
    expect(screen.getByText("Yardage")).toBeVisible();
    expect(fake.patterns[0]?.kind_name).toBe("Yardage");

    await user.click(screen.getByRole("button", { name: "Edit details" }));
    const reopened = screen.getByRole("dialog", { name: "Edit “Pattern 1”" });
    expect(await within(reopened).findByRole("radio", { name: "Yardage" })).toBeChecked();
    expect(within(reopened).queryByRole("radio", { name: "Fabric chart" })).not.toBeInTheDocument();
    await user.click(within(reopened).getByRole("radio", { name: "Pattern" }));
    await user.click(within(reopened).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved “Pattern 1”.")).toBeVisible();
    expect(fake.patterns.map((p) => [p.kind, p.kind_name])).toEqual([["pattern", null]]);
  });

  it("says when her own types didn't load, and Try again brings them back", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    Object.assign(fake.patterns[0] ?? {}, { kind: "other", kind_name: "Fabric chart" });
    server.use(
      http.get("*/api/v1/patterns/kind-names", () =>
        HttpResponse.json({ code: "boom", detail: "Server trouble." }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute("/patterns/new");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load the types you named before.");
    expect(screen.getByRole("radio", { name: "Pattern" })).toBeChecked();
    server.resetHandlers();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("radio", { name: "Fabric chart" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
