/// <reference lib="dom" />

import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const twoPagePdf = fileURLToPath(new URL("./fixtures/story10-two-page.pdf", import.meta.url));

test("unfinished Add a pattern form and PDF selection survive sign-out and same-account sign-in", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const unique = `draft_${Date.now().toString(36)}`;
  const title = `Unfinished design ${unique}`;
  const password = "knit2purl2!";

  await page.goto("/sign-up");
  await page.getByLabel("Username").fill(unique);
  await page.getByLabel("Email").fill(`${unique}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Designer (optional)").fill("Draft Studio");
  await page.getByRole("button", { name: /Tags and projects/ }).click();
  await page.getByRole("checkbox", { name: "Formal" }).check();
  await page.getByLabel("Custom Designer Tag").fill("unfinished custom tag");
  await page.getByLabel("File", { exact: true }).setInputFiles(twoPagePdf);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Username or email").fill(unique);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Upload" })).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("Designer (optional)")).toHaveValue("Draft Studio");
  await expect(page.getByRole("checkbox", { name: "Formal" })).toBeChecked();
  await expect(page.getByLabel("Custom Designer Tag")).toHaveValue("unfinished custom tag");

  // Verify the complete File (not merely its name) was kept after sign-out.
  // The final upload must work without another file-picker interaction.
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
});
