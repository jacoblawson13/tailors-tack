import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Story 1's happy path plus opening a PDF, end to end through nginx, the backend, the database,
 * and the PDF volume. A unique username per run means the test can run
 * against a stack that already has data in it.
 */
test("sign up, upload a pattern, open it, sign out, sign back in", async ({ page }) => {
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

  await test.step("open the pattern and see its page drawn by PDF.js", async () => {
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(page.getByText("Page 1 of 1")).toBeVisible();
    const canvas = page.getByRole("figure", { name: "Page 1 of 1" }).locator("canvas");
    // An undrawn canvas stays 0 pixels wide; a drawn one has the page's pixels.
    await expect(canvas).toHaveAttribute("width", /^[1-9]\d*$/);
    const fitted = Number(await canvas.getAttribute("width"));

    // Zooming to 200% redraws the page at about twice the pixels (give or take one for
    // rounding), so it stays sharp instead of being stretched.
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(page.getByText("200%")).toBeVisible();
    await expect
      .poll(async () => Number(await canvas.getAttribute("width")))
      .toBeGreaterThanOrEqual(fitted * 2 - 1);
    await page.getByRole("link", { name: "My patterns" }).first().click();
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
