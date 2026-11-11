import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { error, fake, seedClip, seedPatterns, seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

async function search(text: string) {
  const user = userEvent.setup();
  const input = await screen.findByRole("textbox", { name: "Search library" });
  await user.clear(input);
  await user.type(input, text);
  await user.click(screen.getByRole("button", { name: "Search" }));
}

function seed() {
  const owner = seedUser();
  seedPatterns(2, owner.id);
  const [a, b] = fake.patterns;
  if (!a || !b) throw new Error("Missing fixtures");
  a.title = "Chloe dress";
  a.designer = "Elliott Makes";
  a.designer_tags = ["Casual"];
  b.title = "Winter coat";
  b.designer = "Studio North";
  seedClip(a.id, { title: "Dress fabric", tags: ["Yardage"] });
  seedClip(b.id, { title: "Coat fabric", tags: ["yardage"] });
  seedClip(b.id, { title: "Coat instructions", tags: ["instructions"] });
  return { a, b };
}

describe("Backlog 4 library tags and search", () => {
  it.each(["  chloe  ", "elliott", "casUAL", "yardage"])(
    "searches %s across library metadata",
    async (q) => {
      seed();
      renderRoute("/patterns");
      await search(q);
      expect(await screen.findByRole("heading", { name: "Chloe dress" })).toBeVisible();
      if (q !== "yardage")
        await waitFor(() => {
          expect(screen.queryByRole("heading", { name: "Winter coat" })).not.toBeInTheDocument();
        });
      else expect(screen.getByRole("heading", { name: "Winter coat" })).toBeVisible();
    },
  );

  it("shows no matches and clears the search", async () => {
    seed();
    renderRoute("/patterns");
    await search("missing");
    expect(await screen.findByRole("heading", { name: "No matching files" })).toBeVisible();
    await userEvent.click(screen.getByRole("link", { name: "Clear search" }));
    expect(await screen.findByRole("heading", { name: "Chloe dress" })).toBeVisible();
  });

  it("uses compact preview cards for All clips without hiding the PDF link", async () => {
    seed();
    renderRoute("/patterns?view=clips");

    const region = await screen.findByRole("region", { name: "Clips across all patterns" });
    const list = within(region).getByRole("list");
    expect(list).toHaveClass("gap-2", "lg:grid-cols-2", "2xl:grid-cols-3");
    const card = (await within(region).findByRole("heading", { name: "Dress fabric" })).closest(
      "li",
    );
    expect(card).not.toBeNull();
    expect(card).toHaveClass("flex", "p-3");
    expect(
      within(card as HTMLElement).getByRole("img", { name: "Preview of Dress fabric" }),
    ).toHaveClass("max-h-24");
    expect(
      within(card as HTMLElement).getByRole("button", {
        name: "Show in file, Dress fabric, page 1",
      }),
    ).toBeVisible();
  });

  it("filters one clip kind across two patterns and persists edited tags on remount", async () => {
    const { a } = seed();
    const user = userEvent.setup();
    const rendered = renderRoute("/patterns?view=clips&tag=YARDAGE");
    expect(await screen.findByRole("heading", { name: "Dress fabric" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Coat fabric" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Coat instructions" })).not.toBeInTheDocument();
    const region = screen.getByRole("region", { name: "Clips across all patterns" });
    const row = within(region).getByRole("heading", { name: "Dress fabric" }).closest("li");
    if (!row) throw new Error("Missing clip row");
    await user.click(within(row).getByRole("button", { name: "Edit clip tags" }));
    await user.type(within(row).getByLabelText("Clip tag", { exact: true }), "  Cutting  ");
    await user.click(within(row).getByRole("button", { name: "Save clip tags" }));
    await waitFor(() => {
      expect(within(row).getByText("Clip tags: Yardage, Cutting")).toBeVisible();
    });
    expect(fake.clips.find((clip) => clip.pattern_id === a.id)?.tags).toEqual([
      "Yardage",
      "Cutting",
    ]);
    rendered.unmount();
    renderRoute("/patterns?view=clips&tag=cutting");
    expect(await screen.findByRole("heading", { name: "Dress fabric" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Coat fabric" })).not.toBeInTheDocument();
  });

  it("rejects whitespace and duplicate clip tags with associated errors", async () => {
    seed();
    const user = userEvent.setup();
    renderRoute("/patterns?view=clips&q=Dress");
    await screen.findByRole("heading", { name: "Dress fabric" });
    await user.click(screen.getByRole("button", { name: "Edit clip tags" }));
    const input = screen.getByLabelText("Clip tag", { exact: true });
    await user.type(input, "   ");
    await user.click(screen.getByRole("button", { name: "Add clip tag" }));
    expect(input).toHaveAccessibleDescription(/Enter a clip tag/);
    await user.clear(input);
    await user.type(input, "  YARDAGE  ");
    await user.click(screen.getByRole("button", { name: "Add clip tag" }));
    expect(input).toHaveAccessibleDescription(/already selected/);
    await user.click(screen.getByRole("button", { name: "Remove clip tag Yardage" }));
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: "Save clip tags" }));
    await waitFor(() => {
      expect(screen.getByText("Clip tags: None")).toBeVisible();
    });
  });

  it("retains search and clip tag when paging beyond25 results", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (!pattern) throw new Error("Missing pattern");
    for (let i = 1; i <= 26; i++)
      seedClip(pattern.id, { title: `Fabric ${String(i)}`, tags: ["yardage"] });
    const { router } = renderRoute("/patterns?view=clips&q=Fabric&tag=yardage");
    await screen.findByRole("heading", { name: "Fabric 26" });
    await userEvent.click(screen.getByRole("link", { name: "Next page" }));
    expect(await screen.findByRole("heading", { name: "Fabric 1" })).toBeVisible();
    expect(router.state.location.search).toContain("tag=yardage");
    expect(router.state.location.search).toContain("q=Fabric");
    expect(router.state.location.search).toContain("view=clips");
  });

  it("shows clip loading, errors with retry and empty results", async () => {
    seedUser();
    server.use(
      http.get("*/api/v1/clips", async () => {
        await delay(30);
        return error(503, "unavailable", "Try later.");
      }),
    );
    renderRoute("/patterns?view=clips");
    expect(await screen.findByText("Loading clips across your library…")).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later.");
    server.use(
      http.get("*/api/v1/clips", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 25 }),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No clips yet. Open a pattern/)).toBeVisible();
  });
});
