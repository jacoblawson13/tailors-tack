import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * SCRUM-26's happy path: projects work like Google Drive folders. Make a folder
 * with a folder inside it, add a pattern to it, find it through the breadcrumb,
 * then delete the folder: the folder goes to Recently Deleted and the pattern stays
 * in the library (backlog item 11).
 */
test("Projects as folders: nest, add a pattern, delete", async ({ page }) => {
  const run = Date.now().toString(36);
  const title = `Folders ${run}`;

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
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  });

  await test.step("make a folder with a folder inside it", async () => {
    await page.goto("/projects");
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Project name").fill("Sewing");
    await page.getByRole("button", { name: "Save project" }).click();
    const folders = page.getByRole("list", { name: "Folders" });
    await folders.getByRole("link", { name: /Sewing/ }).click();

    await page.getByRole("button", { name: "New folder" }).click();
    const folderForm = page.getByRole("form", { name: "New folder in Sewing" });
    await expect(folderForm).toBeVisible();
    await folderForm.getByLabel("Folder name").fill("Dresses");
    await folderForm.getByRole("button", { name: "Save folder" }).click();
    await folders.getByRole("link", { name: /Dresses/ }).click();
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("Projects›Sewing›Dresses");
  });

  await test.step("add the pattern to the inner folder", async () => {
    await page.getByRole("button", { name: "Add from library" }).click();
    const dialog = page.getByRole("dialog", { name: "Add from library to “Dresses”" });
    await dialog.getByRole("checkbox", { name: title }).check();
    await dialog.getByRole("button", { name: "Add 1 file" }).click();
    await expect(page.getByRole("list", { name: "Files" }).getByText(title)).toBeVisible();
  });

  await test.step("delete the outer folder; the pattern stays in the library", async () => {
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
