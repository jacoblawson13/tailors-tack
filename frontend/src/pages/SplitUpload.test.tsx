import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { fakePdf } from "../test/fakePdf";
import { fake, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

const pdf = () => new File(["%PDF-1.7 test"], "wrap.pdf", { type: "application/pdf" });

async function startSplit(pages = 6) {
  fakePdf.pageCount = pages;
  seedUser();
  renderRoute("/patterns/new");
  await screen.findByRole("heading", { name: "Upload" });
  const user = userEvent.setup();
  await user.upload(screen.getByLabelText("File"), pdf());
  await user.type(screen.getByLabelText("Title"), "Wrap Dress");
  await user.click(screen.getByRole("checkbox", { name: /Split file/ }));
  const parts = screen.getByRole("group", { name: "Parts" });
  expect(await within(parts).findByText("6 pages")).toBeVisible();
  return { user, parts };
}

describe("Split file on the upload form", () => {
  it("swaps the single type choice for a list of typed parts", async () => {
    seedUser();
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Upload" });
    expect(screen.getByRole("group", { name: "What is this?" })).toBeVisible();
    await userEvent.click(screen.getByRole("checkbox", { name: /Split file/ }));
    expect(screen.queryByRole("group", { name: "What is this?" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Part 1 type")).toHaveValue("pattern");
    expect(screen.getByRole("checkbox", { name: "Keep original" })).toBeChecked();
  });

  it("names each part by its type, keeps the original, and lists the parts", async () => {
    const { user, parts } = await startSplit();
    await user.type(within(parts).getByLabelText("Part 1 pages"), "1-4");
    await user.click(within(parts).getByRole("button", { name: "Add part" }));
    await user.selectOptions(within(parts).getByLabelText("Part 2 type"), "Instructions");
    await user.type(within(parts).getByLabelText("Part 2 pages"), "5-6");

    const names = within(parts).getByRole("list", { name: "Saved as" });
    expect(
      within(names)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Wrap Dress - Pattern", "Wrap Dress - Instructions"]);
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    const done = await screen.findByText(/Added “Wrap Dress” and split it into 2 files/);
    expect(done.closest("[role=status]")).toHaveTextContent("Wrap Dress - Instructions");
    const live = fake.patterns.filter((p) => !p.deleted_at).map((p) => [p.title, p.kind]);
    expect(live).toEqual([
      ["Wrap Dress", "pattern"],
      ["Wrap Dress - Pattern", "pattern"],
      ["Wrap Dress - Instructions", "instructions"],
    ]);
  });

  it("sends the whole file to Recently Deleted when Keep original is unticked", async () => {
    const { user, parts } = await startSplit();
    await user.selectOptions(within(parts).getByLabelText("Part 1 type"), "Other…");
    await user.type(within(parts).getByLabelText("Part 1 type name (optional)"), "Fabric chart");
    await user.type(within(parts).getByLabelText("Part 1 pages"), "2");
    await user.click(within(parts).getByRole("checkbox", { name: "Keep original" }));
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByText(/Split it into 1 file/)).toBeVisible();
    expect(fake.patterns.filter((p) => !p.deleted_at).map((p) => p.title)).toEqual([
      "Wrap Dress - Fabric chart",
    ]);
  });

  it("adds the page numbers when two parts share a type", async () => {
    const { user, parts } = await startSplit();
    await user.type(within(parts).getByLabelText("Part 1 pages"), "1-2");
    await user.click(within(parts).getByRole("button", { name: "Add part" }));
    await user.type(within(parts).getByLabelText("Part 2 pages"), "3");
    const names = within(parts).getByRole("list", { name: "Saved as" });
    expect(
      within(names)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Wrap Dress - Pattern (pages 1-2)", "Wrap Dress - Pattern (pages 3)"]);
  });

  it("puts a page range past the end on that part's pages box and uploads nothing", async () => {
    const { user, parts } = await startSplit();
    const pages = within(parts).getByLabelText("Part 1 pages");
    await user.type(pages, "4-9");
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(pages).toBeInvalid();
    expect(pages).toHaveAccessibleDescription(/This file has 6 pages\./);
    expect(pages).toHaveFocus();
    expect(fake.patterns).toEqual([]);
  });

  it("puts unreadable pages on that part's box", async () => {
    const { user, parts } = await startSplit();
    await user.type(within(parts).getByLabelText("Part 1 pages"), "1-3");
    await user.click(within(parts).getByRole("button", { name: "Add part" }));
    const second = within(parts).getByLabelText("Part 2 pages");
    await user.type(second, "five");
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(second).toHaveAccessibleDescription(/Enter one page, such as 4, or a range/);
    expect(within(parts).getByLabelText("Part 1 pages")).toBeValid();
  });

  it("removes a part", async () => {
    const { user, parts } = await startSplit();
    await user.click(within(parts).getByRole("button", { name: "Add part" }));
    expect(within(parts).getByLabelText("Part 2 pages")).toBeVisible();
    await user.click(within(parts).getByRole("button", { name: "Remove part 2" }));
    expect(within(parts).queryByLabelText("Part 2 pages")).not.toBeInTheDocument();
    expect(within(parts).queryByRole("button", { name: /Remove part/ })).not.toBeInTheDocument();
  });

  it("keeps the whole file and says why when a part's name is taken (409)", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const existing = fake.patterns[0];
    if (!existing) throw new Error("No pattern");
    existing.title = "Wrap Dress - Pattern";
    fakePdf.pageCount = 6;
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Upload" });
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("File"), pdf());
    await user.type(screen.getByLabelText("Title"), "Wrap Dress");
    await user.click(screen.getByRole("checkbox", { name: /Split file/ }));
    const parts = screen.getByRole("group", { name: "Parts" });
    await within(parts).findByText("6 pages");
    await user.type(within(parts).getByLabelText("Part 1 pages"), "1-6");
    await user.click(screen.getByRole("radio", { name: "Just this file (no folder)" }));
    await user.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It was added whole, without splitting. You already have a file with one of these names.",
    );
    expect(screen.getByText(/Added “Wrap Dress” to your library/)).toBeVisible();
  });

  it("counts one page per photo", async () => {
    seedUser();
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Upload" });
    const user = userEvent.setup();
    const photo = (name: string) => new File(["photo"], name, { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("File"), [photo("a.jpg"), photo("b.jpg")]);
    await user.click(screen.getByRole("checkbox", { name: /Split file/ }));
    expect(within(screen.getByRole("group", { name: "Parts" })).getByText("2 pages")).toBeVisible();
  });
});
