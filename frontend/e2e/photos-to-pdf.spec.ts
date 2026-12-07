import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const jpg = fileURLToPath(new URL("./fixtures/photo.jpg", import.meta.url));
const heic = fileURLToPath(new URL("./fixtures/photo.heic", import.meta.url));

/**
 * Sprint 3 feature 1: photos chosen together become one PDF, a page each, through
 * the real backend (Pillow and pi-heif inside the Docker image) and PDF.js.
 */
test("two photos, a JPG and an iPhone HEIC, upload as one two-page PDF", async ({ page }) => {
  const runId = Date.now().toString(36);
  const title = `Photo pattern ${runId}`;
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Username").fill("photos_" + runId);
  await page.getByLabel("Email").fill("photos_" + runId + "@example.com");
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();

  await page.getByRole("link", { name: "Upload your first file" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("File", { exact: true }).setInputFiles([jpg, heic]);
  await expect(page.getByRole("list", { name: /2 files chosen/ })).toHaveText(
    /photo\.jpg\s*photo\.heic/,
  );
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText(`Added “${title}” to your library.`)).toBeVisible();

  await page.getByRole("link", { name: title }).click();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  const canvas = page.getByRole("figure", { name: "Page 1 of 2" }).locator("canvas");
  await expect(canvas).toHaveAttribute("width", /^[1-9]\d*$/);
});
