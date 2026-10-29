import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

test("Designer Tags survive upload, editing and reload and can be reused", async ({ page }) => {
  const runId = Date.now().toString(36);
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Username").fill("tags_" + runId);
  await page.getByLabel("Email").fill("tags_" + runId + "@example.com");
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("link", { name: "Add your first pattern" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Tag audit " + runId);
  await page.getByLabel("Casual", { exact: true }).check();
  await page.getByLabel("Custom Designer Tag").fill("  Studio audit  ");
  await page.getByRole("button", { name: "Add tag", exact: true }).click();
  await page.getByLabel("Custom Designer Tag").fill("studio AUDIT");
  await page.getByRole("button", { name: "Add tag", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("That Designer Tag is already selected.");
  await page.getByLabel("Custom Designer Tag").fill("");
  await page.getByLabel("Pattern PDF").setInputFiles(samplePdf);
  await page.getByRole("button", { name: "Upload pattern" }).click();
  await expect(page.getByText("Studio audit", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Tag audit " + runId, exact: true }).click();
  await page.getByRole("button", { name: "Designer Tags", exact: true }).click();
  await expect(page.getByLabel("Casual", { exact: true })).toBeChecked();
  await page.getByLabel("Custom Designer Tag").fill("Edited audit");
  await page.getByRole("button", { name: "Add tag", exact: true }).click();
  await page.getByRole("button", { name: "Save Designer Tags", exact: true }).click();
  await expect(page.getByText("Designer Tags saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Edited audit", { exact: true })).toBeChecked();
  await page.goto("/patterns/new");
  await expect(page.getByLabel("Edited audit", { exact: true })).toBeVisible();
  await page.getByLabel("Edited audit", { exact: true }).check();
  await expect(page.getByLabel("Edited audit", { exact: true })).toBeChecked();
});
