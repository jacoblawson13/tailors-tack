import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Sprint 5 feature 1: upload a pattern's files into one pattern folder, then add
 * the folder to a project and open it there to see every file.
 */
test("Pattern folders: upload two files into Fall Dress, then open it in a project", async ({
  page,
}) => {
  const run = Date.now().toString(36);
  const folder = `Fall Dress ${run}`;

  await test.step("sign up", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Username").fill(`folder_${run}`);
    await page.getByLabel("Email").fill(`folder_${run}@example.com`);
    await page.getByLabel("Password").fill("knit2purl2!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();
  });

  await test.step("upload the pattern into a new pattern folder", async () => {
    await page.goto("/patterns/new");
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByLabel("New pattern folder name").fill(folder);
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue(`${folder} - Pattern`);
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByRole("link", { name: folder })).toBeVisible();
  });

  await test.step("upload the instructions from inside the folder", async () => {
    await page.getByRole("link", { name: folder }).click();
    await page.getByRole("link", { name: "Upload to this folder" }).click();
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByRole("radio", { name: "Instructions" }).check();
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByText("2 files in this pattern folder")).toBeVisible();
    await expect(page.getByRole("link", { name: `${folder} - Instructions` })).toBeVisible();
  });

  await test.step("add the folder to a new project and open it there", async () => {
    await page.getByRole("button", { name: `More for ${folder}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Add to projects…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "New project" }).click();
    await dialog.getByLabel("Project name").fill(`Holiday ${run}`);
    await dialog.getByRole("button", { name: /Create|Save/ }).click();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(`Added “${folder}” to “Holiday ${run}”.`)).toBeVisible();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Projects" })
      .click();
    await page
      .getByRole("link", { name: `Holiday ${run}` })
      .first()
      .click();
    await page.getByRole("list", { name: "Pattern folders" }).getByRole("link").click();
    const files = page.getByRole("list", { name: `Files in ${folder}` });
    await expect(files.getByText(`${folder} - Pattern`)).toBeVisible();
    await expect(files.getByText(`${folder} - Instructions`)).toBeVisible();
  });
});
