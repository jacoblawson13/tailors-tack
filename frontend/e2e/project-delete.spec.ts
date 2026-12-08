import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Make a project, add a pattern to it, then delete the project: it goes to
 * Recently Deleted and the pattern stays in the library (backlog item 11).
 * Projects no longer hold folders (Sprint 4 item 4).
 */
test("Projects: add a pattern, delete the project, keep the pattern", async ({ page }) => {
  const run = Date.now().toString(36);
  const title = `Project ${run}`;

  await test.step("sign up and upload a pattern", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Username").fill(`folders_${run}`);
    await page.getByLabel("Email").fill(`folders_${run}@example.com`);
    await page.getByLabel("Password").fill("knit2purl2!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();

    await page.goto("/patterns/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });

  await test.step("make a project and open it", async () => {
    await page.goto("/projects");
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Project name").fill("Sewing");
    await page.getByRole("button", { name: "Save project" }).click();
    await page
      .getByRole("list", { name: "Your projects" })
      .getByRole("link", { name: /Sewing/ })
      .click();
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("Projects›Sewing");
    await expect(page.getByRole("button", { name: "New folder" })).toHaveCount(0);
  });

  await test.step("add the pattern to it", async () => {
    await page.getByRole("button", { name: "Add from library" }).click();
    const dialog = page.getByRole("dialog", { name: "Add from library to “Sewing”" });
    await dialog.getByRole("checkbox", { name: title }).check();
    await dialog.getByRole("button", { name: "Add 1 file" }).click();
    await expect(page.getByRole("list", { name: "Files" }).getByText(title)).toBeVisible();
  });

  await test.step("delete the project; the pattern stays in the library", async () => {
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Projects" })
      .click();
    await page.getByRole("button", { name: "More for Sewing" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(page.getByText(`“${title}” is still in your library.`)).toBeVisible();

    await page.goto("/patterns");
    await expect(page.getByRole("link", { name: title })).toBeVisible();

    await page.goto("/patterns/deleted");
    await expect(
      page.getByRole("list", { name: "Deleted projects" }).getByText("Sewing"),
    ).toBeVisible();
  });
});
