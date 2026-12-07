/// <reference lib="dom" />

import { createNoteProject } from "./fixtures/noteProject";

import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const twoPagePdf = fileURLToPath(new URL("./fixtures/story10-two-page.pdf", import.meta.url));

test("sign-out saves the active page and restores Draw, Notes and zoom on sign-in", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const unique = `resume_${Date.now().toString(36)}`;
  const title = `Session recovery ${unique}`;
  const username = unique;
  const password = "knit2purl2!";
  const savedNote = `Keep the pattern aligned ${unique}`;

  await page.goto("/sign-up");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("File", { exact: true }).setInputFiles(twoPagePdf);
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const response = await page.request.get("/api/v1/patterns");
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as { items: { id: number; title: string }[] };
  const pattern = items.find((item) => item.title === title);
  if (!pattern) throw new Error("Uploaded pattern is missing from the library.");

  await createNoteProject(page, pattern.id);
  await page.goto(`/patterns/${String(pattern.id)}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.getByRole("button", { name: "Edit notes" }).click();
  await page.getByRole("button", { name: "Draw" }).click();
  await page.getByRole("button", { name: "Eraser" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("textbox", { name: "Go to page" }).fill("2");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Add a note for Test sewing project" }).click();
  await page.getByLabel("New note for Test sewing project, page 2").fill(savedNote);
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText(savedNote)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const signedOutSession = await page.request.get("/api/v1/users/me");
  // The server must not still recognize an authenticated reader.
  expect(signedOutSession.status()).toBe(401);

  await page.getByLabel("Username or email").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Eraser" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Edit notes" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("125%")).toBeVisible();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.getByText(savedNote)).toBeVisible();

  const saved = await page.request.get(`/api/v1/patterns/${String(pattern.id)}`);
  expect(saved.ok()).toBe(true);
  expect(((await saved.json()) as { last_viewed_page: number }).last_viewed_page).toBe(2);
});
