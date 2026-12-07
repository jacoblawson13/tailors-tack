/// <reference lib="dom" />

import { createNoteProject } from "./fixtures/noteProject";

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/** Read the committed, account-keyed snapshot from real browser storage. */
async function offlineSnapshot(page: Page, ownerId: number, patternId: number) {
  return page.evaluate(
    ({ ownerId, patternId }) =>
      new Promise<{ bytes: number; notes: string[] } | null>((resolve, reject) => {
        const request = indexedDB.open("tailors-tac-offline", 3);
        request.onerror = () => {
          reject(request.error ?? new Error("Unable to open offline storage."));
        };
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction("saved-patterns", "readonly");
          const saved = transaction.objectStore("saved-patterns").get([ownerId, patternId]);
          saved.onerror = () => {
            reject(saved.error ?? new Error("Unable to read the PDF copy."));
          };
          saved.onsuccess = () => {
            const entry = saved.result as { pdf: Blob; notes: { body: string }[] } | undefined;
            resolve(
              entry ? { bytes: entry.pdf.size, notes: entry.notes.map((note) => note.body) } : null,
            );
          };
          transaction.oncomplete = () => {
            db.close();
          };
        };
      }),
    { ownerId, patternId },
  );
}

test("AT-10.4: a fresh offline tab opens the saved library, PDF and notes", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const unique = Date.now().toString(36);
  const title = `Offline reopen ${unique}`;
  const noteBody = `Check seam allowance ${unique}`;

  await page.goto("/sign-up");
  await page.getByLabel("Username").fill(`reopen_${unique}`);
  await page.getByLabel("Email").fill(`reopen_${unique}@example.com`);
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const me = await page.request.get("/api/v1/users/me");
  expect(me.ok()).toBeTruthy();
  const { id: ownerId } = (await me.json()) as { id: number };

  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const response = await page.request.get("/api/v1/patterns");
  expect(response.ok()).toBeTruthy();
  const { items } = (await response.json()) as { items: { id: number; title: string }[] };
  const pattern = items.find((item) => item.title === title);
  if (!pattern) throw new Error("Newly uploaded PDF not found in the online library.");

  await createNoteProject(page, pattern.id);
  await page.goto(`/patterns/${String(pattern.id)}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  // Downloads are opt-in (Sprint 4 item 8): choose to keep this file on the device.
  await page.getByRole("button", { name: "Make available offline" }).click();
  await page.getByRole("button", { name: "Edit notes" }).click();
  await page.getByRole("button", { name: "Add a note for Test sewing project" }).click();
  await page.getByLabel("New note for Test sewing project, page 1").fill(noteBody);
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText(noteBody)).toBeVisible();

  // A completed snapshot, rather than the PDF's in-memory query cache, is required.
  await expect
    .poll(async () => offlineSnapshot(page, ownerId, pattern.id))
    .toEqual({
      bytes: expect.any(Number),
      notes: [noteBody],
    });
  expect((await offlineSnapshot(page, ownerId, pattern.id))?.bytes).toBeGreaterThan(0);
  await expect
    .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
      timeout: 45_000,
    })
    .toBe(true);

  await page.close(); // Remove all React memory and close the original document.
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto(`/patterns?reopened=${unique}`);
  await expect(reopened.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
  await expect(reopened.getByRole("link", { name: title })).toBeVisible();
  await expect(
    reopened.getByText("Showing only files saved for offline reading", { exact: false }),
  ).toBeVisible();

  await reopened.getByRole("link", { name: title }).click();
  await expect(reopened.getByRole("heading", { name: title })).toBeVisible();
  await expect(reopened.getByRole("img", { name: "Downloaded" })).toBeVisible();
  // Confirm PDF.js actually painted a page instead of merely showing the PDF title.
  await expect
    .poll(async () =>
      reopened
        .locator('figure[aria-label^="Page 1 of"] canvas')
        .evaluate((canvas) => (canvas as HTMLCanvasElement).width),
    )
    .toBeGreaterThan(0);
  // Notes are always on show; offline there is no Edit notes button.
  await expect(reopened.getByRole("button", { name: "Edit notes" })).toHaveCount(0);
  await expect(reopened.getByText(noteBody)).toBeVisible();
  const offlineNotices = reopened.getByText("Notes are read-only while offline.");

  await expect(offlineNotices).toHaveCount(2);
  await expect(offlineNotices.filter({ visible: true }).first()).toBeVisible();
  await expect(reopened.getByRole("navigation", { name: "Main" })).toContainText("Offline");
  await expect(
    reopened.getByRole("button", { name: "Add a note for Test sewing project" }),
  ).toHaveCount(0);
  await expect(reopened.getByRole("button", { name: "Draw" })).toHaveCount(0);
  await context.setOffline(false);
});
