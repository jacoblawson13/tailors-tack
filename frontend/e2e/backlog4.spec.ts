import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

test("Backlog 4: pattern and clip tags, private whole-library search and cross-pattern filtering", async ({
  page,
  browser,
}) => {
  const run = Date.now().toString(36);
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Username").fill(`backlog4_${run}`);
  await page.getByLabel("Email").fill(`backlog4_${run}@example.com`);
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const titles = [`Chloe ${run}`, `Winter ${run}`];
  for (const [i, title] of titles.entries()) {
    await page.goto("/patterns/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Designer (optional)").fill(i === 0 ? "Elliott Makes" : "Studio North");
    await page.getByRole("button", { name: /Tags and projects/ }).click();
    await page.getByLabel(i === 0 ? "Casual" : "Formal", { exact: true }).check();
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  const patterns = await page.request.get("/api/v1/patterns");
  expect(patterns.ok()).toBeTruthy();
  const library = (await patterns.json()) as { items: { id: number; title: string }[] };
  const a = library.items.find((p) => p.title === titles[0]);
  const b = library.items.find((p) => p.title === titles[1]);
  if (!a || !b) throw new Error("Uploaded patterns missing");
  for (const [id, title] of [
    [a.id, "Dress fabric"],
    [b.id, "Coat fabric"],
    [b.id, "Coat instructions"],
  ] as const) {
    const response = await page.request.post(`/api/v1/patterns/${String(id)}/clips`, {
      data: { page_number: 1, x: 0.1, y: 0.2, width: 0.5, height: 0.25, title },
    });
    expect(response.status()).toBe(201);
  }

  await page.goto(`/patterns/${String(a.id)}?view=clips`);
  await page.getByRole("button", { name: "Dress fabric, page 1" }).click();
  await page.getByRole("button", { name: "Edit tags", exact: true }).click();
  await page.getByLabel("Clip tag", { exact: true }).fill("  Yardage  ");
  await page.getByRole("button", { name: "Save clip tags" }).click();
  await expect(
    page
      .getByRole("button", { name: "Dress fabric, page 1" })
      .getByText("Tags: Yardage", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Dress fabric, page 1" }).click();
  await expect(
    page
      .getByRole("button", { name: "Dress fabric, page 1" })
      .getByText("Tags: Yardage", { exact: true }),
  ).toBeVisible();

  await page.goto("/patterns?view=clips");
  const coat = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Coat fabric", exact: true }) });
  await coat.getByRole("button", { name: "Edit clip tags" }).click();
  await coat.getByLabel("Clip tag", { exact: true }).fill("yardage");
  await coat.getByRole("button", { name: "Save clip tags" }).click();
  await expect(coat.getByText("Clip tags: yardage", { exact: true })).toBeVisible();

  for (const search of [titles[0], "ELLIOTT", "casUAL"]) {
    await page.goto("/patterns");
    await page.getByRole("textbox", { name: "Search library" }).fill(` ${search} `);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("heading", { name: titles[0], exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: titles[1], exact: true })).toHaveCount(0);
  }
  await page.goto("/patterns?view=clips");
  await page.getByLabel("Filter by clip tag").fill("  YARDAGE  ");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dress fabric", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coat fabric", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coat instructions", exact: true })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(page.getByLabel("Filter by clip tag")).toHaveValue("YARDAGE");
  await expect(page.getByRole("img", { name: "Preview of Dress fabric" })).toHaveAttribute(
    "width",
    /^[1-9]\d*$/,
  );
  await expect(page.getByRole("img", { name: "Preview of Coat fabric" })).toHaveAttribute(
    "width",
    /^[1-9]\d*$/,
  );

  // A second cookie jar proves search cannot disclose this owner's live data.
  const other = await browser.newContext();
  try {
    const origin = new URL(page.url()).origin;
    const created = await other.request.post(`${origin}/api/v1/users`, {
      data: {
        username: `private_${run}`,
        email: `private_${run}@example.com`,
        password: "knit2purl2!",
      },
    });
    expect(created.status()).toBe(201);
    for (const path of [`patterns?q=${encodeURIComponent(titles[0])}`, "clips?tag=yardage"]) {
      const result = await other.request.get(`${origin}/api/v1/${path}`);
      expect(result.status()).toBe(200);
      expect(await result.json()).toMatchObject({ total: 0, items: [] });
    }
  } finally {
    await other.close();
  }
});
