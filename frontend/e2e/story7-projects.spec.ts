import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Backlog item 7's happy path: record a make of a pattern, write a note for the
 * pattern and one for the project, and find both where they belong after a reload.
 */
test("Story 7: create a project, keep pattern notes and project notes apart", async ({
  page,
}) => {
  const run = Date.now().toString(36);
  const title = `Projects ${run}`;

  await test.step("sign up and upload a pattern", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Username").fill(`story7_${run}`);
    await page.getByLabel("Email").fill(`story7_${run}@example.com`);
    await page.getByLabel("Password").fill("knit2purl2!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "No patterns yet" })).toBeVisible();

    await page.goto("/patterns/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Pattern PDF").setInputFiles(samplePdf);
    await page.getByRole("button", { name: "Upload pattern" }).click();
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  });

  const projects = page.getByRole("region", { name: "Projects" });

  await test.step("create a project with a name, size and fabric", async () => {
    await projects.getByRole("button", { name: "New project" }).click();
    await projects.getByLabel("Project name").fill("Linen dress");
    await projects.getByLabel(/^Size/).fill("12");
    await projects.getByLabel("Fabric description").fill("Washed linen, olive");
    await projects.getByRole("button", { name: "Save project" }).click();
    await expect(projects.getByText(/Project “Linen dress” saved/)).toBeVisible();
  });

  await test.step("write a pattern note and a project note on page 1", async () => {
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    const notes = page.getByRole("complementary", { name: "Notes for page 1" });

    await notes.getByRole("button", { name: "Add a pattern note" }).click();
    await notes.getByLabel("New pattern note for page 1").fill("Easier to do step 8 first");
    await notes.getByRole("button", { name: "Save note" }).click();
    await expect(notes.getByText("Note saved.")).toBeVisible();

    // On a one-page PDF the sticky toolbar can sit over the bottom sheet until the
    // page is scrolled down, as it would be while reading.
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await notes.getByRole("button", { name: "Add a note for Linen dress" }).click();
    await notes.getByLabel("New note for Linen dress, page 1").fill("Lengthened the hem 3 cm");
    await notes.getByRole("button", { name: "Save note" }).click();
    await expect(notes.getByText("Lengthened the hem 3 cm")).toBeVisible();
  });

  await test.step("after a reload, the project and both notes are where they belong", async () => {
    await page.reload();
    const card = projects.getByRole("listitem", { name: "Linen dress" });
    await expect(card.getByText("Washed linen, olive")).toBeVisible();
    await expect(card.getByRole("button", { name: "Showing its notes" })).toBeVisible();

    const notes = page.getByRole("complementary", { name: "Notes for page 1" });
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await expect(
      notes
        .getByRole("region", { name: "Pattern notes for page 1" })
        .getByText("Easier to do step 8 first"),
    ).toBeVisible();
    await expect(
      notes
        .getByRole("region", { name: "Linen dress notes for page 1" })
        .getByText("Lengthened the hem 3 cm"),
    ).toBeVisible();
  });
});
