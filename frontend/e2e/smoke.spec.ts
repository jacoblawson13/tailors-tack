import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Story 1's happy path, end to end through nginx, the backend, the database,
 * and the PDF volume. A unique username per run means the test can run
 * against a stack that already has data in it.
 */
test("sign up, upload a pattern, see it, sign out, sign back in", async ({ page }) => {
  const runId = Date.now().toString(36);
  const username = `smoke_${runId}`;
  const password = "knit2purl2!";
  const title = `Smoke Test Sweater ${runId}`;

  await test.step("a signed-out visitor is sent to sign in", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  await test.step("sign up and land in an empty library", async () => {
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Email").fill(`${username}@example.com`);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "No patterns yet" })).toBeVisible();
    await expect(page.getByText(`Signed in as ${username}`)).toBeVisible();
  });

  await test.step("upload a PDF and see it in the library", async () => {
    await page.getByRole("link", { name: "Add your first pattern" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Designer (optional)").fill("Smoke Test Designs");
    await page.getByLabel("Pattern PDF").setInputFiles(samplePdf);
    await page.getByRole("button", { name: "Upload pattern" }).click();

    await expect(page.getByText(`Added “${title}” to your library.`)).toBeVisible();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("by Smoke Test Designs")).toBeVisible();
  });

  await test.step("sign out", async () => {
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  await test.step("sign back in with email and the pattern is still there", async () => {
    await page.getByLabel("Username or email").fill(`${username}@example.com`);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  });
});
