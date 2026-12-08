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
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
    await page.getByRole("button", { name: "Upload" }).click();
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  });

  const projects = page.getByRole("region", { name: "Projects" });

  await test.step("create a project with a name and size", async () => {
    await projects.getByRole("button", { name: "+ Add to project" }).click();
    const assign = page.getByRole("dialog", { name: `Assign “${title}” to projects` });
    await assign.getByRole("button", { name: "New project" }).click();
    await assign.getByLabel("Project name").fill("Linen dress");
    await assign.getByRole("button", { name: "Save project" }).click();
    await expect(assign.getByRole("checkbox", { name: "Linen dress" })).toBeChecked();
    await assign.getByLabel("Size you are cutting").fill("12");
    await assign.getByRole("button", { name: "Save", exact: true }).click();
    await expect(projects.getByText(/added to “Linen dress”/)).toBeVisible();
    await expect(projects.getByRole("option", { name: "Linen dress · 12" })).toBeAttached();
  });

  await test.step("write a PDF note with its project-of-creation tag", async () => {
    await page.getByRole("button", { name: "Edit notes" }).click();
    const notes = page.getByRole("complementary", { name: "Linen dress notes, page 1" });
    await notes.getByRole("button", { name: "Add a note for Linen dress" }).click();
    await notes.getByLabel("New note for Linen dress, page 1").fill("Lengthened hem 3 cm");
    await notes.getByRole("button", { name: "Save note" }).click();
    await expect(notes.getByText("Lengthened hem 3 cm")).toBeVisible();
  });

  await test.step("switch projects without hiding the other project's PDF notes", async () => {
    const response = await page.request.get("/api/v1/patterns");
    expect(response.ok()).toBe(true);
    const library = (await response.json()) as { items: { id: number; title: string }[] };
    const pattern = library.items.find((item) => item.title === title);
    if (!pattern) throw new Error("Test pattern not found.");
    const second = await page.request.post(`/api/v1/patterns/${String(pattern.id)}/projects`, {
      data: { name: "Winter dress" },
    });
    expect(second.status()).toBe(201);
    await page.reload();
    const projectColumn = page.getByRole("complementary", { name: "Linen dress notes, page 1" });
    await expect(projectColumn).toBeVisible();
    await page
      .getByRole("region", { name: "Projects" })
      .getByRole("combobox", { name: "Choose project" })
      .selectOption({ label: "Winter dress · no size" });
    const show = page.getByRole("group", { name: "Notes to show" });
    await show.getByRole("button", { name: /^Other notes/ }).click();
    const otherNotes = page.getByRole("complementary", { name: "Other notes, page 1" });
    await expect(otherNotes.getByText("Lengthened hem 3 cm")).toBeVisible();
    await expect(otherNotes.getByText("Linen dress", { exact: true })).toBeVisible();
    await page.reload();
    await page
      .getByRole("group", { name: "Notes to show" })
      .getByRole("button", { name: /^Other notes/ })
      .click();
    await expect(otherNotes.getByText("Lengthened hem 3 cm")).toBeVisible();
  });
});
