import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Backlog item 7's happy path: record a make of a pattern, write a note for the
 * pattern and one for the project, and find both where they belong after a reload.
 */
test("Story 7: create a project, keep pattern notes and project notes apart", async ({ page }) => {
  const run = Date.now().toString(36);
  const title = `Projects ${run}`;

  await test.step("sign up and upload a pattern", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Username").fill(`story7_${run}`);
    await page.getByLabel("Email").fill(`story7_${run}@example.com`);
    await page.getByLabel("Password").fill("knit2purl2!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();

    await page.goto("/patterns/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("PDF or photos").setInputFiles(samplePdf);
    await page.getByRole("button", { name: "Upload PDF" }).click();
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  });

  const projects = page.getByRole("region", { name: "Projects" });

  await test.step("create a project with a name, size and fabric", async () => {
    await projects.getByRole("button", { name: "Projects", exact: true }).click();
    await projects.getByRole("button", { name: "Assign to project" }).click();
    const assign = page.getByRole("dialog", { name: `Assign “${title}” to projects` });
    await assign.getByRole("button", { name: "New project" }).click();
    await assign.getByLabel("Project name").fill("Linen dress");
    await assign.getByLabel(/^Fabric description/).fill("Washed linen, olive");
    await assign.getByRole("button", { name: "Save project" }).click();
    await expect(assign.getByRole("checkbox", { name: "Linen dress" })).toBeChecked();
    await assign.getByLabel("Size you are cutting").fill("12");
    await assign.getByRole("button", { name: "Save", exact: true }).click();
    await expect(projects.getByText(/added to “Linen dress”/)).toBeVisible();
  });

  await test.step("write a pattern note and a project note on page 1", async () => {
    await page.getByRole("button", { name: "Edit notes" }).click();
    // At iPad size the sheet shows one list at a time; it starts on the project's.
    const show = page.getByRole("group", { name: "Notes to show" });
    await show.getByRole("button", { name: /^Pattern/ }).click();
    const patternNotes = page.getByRole("complementary", { name: "Pattern notes, page 1" });
    const projectNotes = page.getByRole("complementary", { name: "Linen dress notes, page 1" });

    await patternNotes.getByRole("button", { name: "Add a pattern note" }).click();
    await patternNotes.getByLabel("New pattern note for page 1").fill("Easier to do step 8 first");
    await patternNotes.getByRole("button", { name: "Save note" }).click();
    await expect(patternNotes.getByText("Note saved.")).toBeVisible();

    await show.getByRole("button", { name: /^Linen dress/ }).click();
    await projectNotes.getByRole("button", { name: "Add a note for Linen dress" }).click();
    await projectNotes
      .getByLabel("New note for Linen dress, page 1")
      .fill("Lengthened the hem 3 cm");
    await projectNotes.getByRole("button", { name: "Save note" }).click();
    await expect(projectNotes.getByText("Lengthened the hem 3 cm")).toBeVisible();
  });

  await test.step("after a reload, the project and both notes are where they belong", async () => {
    await page.reload();
    const card = projects.getByRole("listitem", { name: "Linen dress" });
    await expect(card.getByText("Washed linen, olive")).toBeVisible();
    const show = page.getByRole("group", { name: "Notes to show" });
    await expect(
      page
        .getByRole("complementary", { name: "Linen dress notes, page 1" })
        .getByText("Lengthened the hem 3 cm"),
    ).toBeVisible();
    await show.getByRole("button", { name: /^Pattern/ }).click();
    await expect(
      page
        .getByRole("complementary", { name: "Pattern notes, page 1" })
        .getByText("Easier to do step 8 first"),
    ).toBeVisible();
  });
});
