/// <reference lib="dom" />

import { createNoteProject } from "./fixtures/noteProject";

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/** Inspect committed IndexedDB state in an actual browser, not a mocked cache. */
async function savedCopy(page: Page, ownerId: number, patternId: number) {
  return page.evaluate(
    ({ ownerId, patternId }) =>
      new Promise<{ pdfSize: number; noteBodies: string[] } | null>((resolve, reject) => {
        const open = indexedDB.open("tailors-tac-offline", 3);
        open.onerror = () => {
          reject(open.error ?? new Error("Could not open offline test database."));
        };
        open.onsuccess = () => {
          const db = open.result;
          const transaction = db.transaction("saved-patterns", "readonly");
          const request = transaction.objectStore("saved-patterns").get([ownerId, patternId]);
          request.onsuccess = () => {
            const record = request.result as { pdf: Blob; notes: { body: string }[] } | undefined;
            resolve(
              record
                ? { pdfSize: record.pdf.size, noteBodies: record.notes.map((note) => note.body) }
                : null,
            );
          };
          request.onerror = () => {
            reject(request.error ?? new Error("Could not read saved offline pattern."));
          };
          transaction.oncomplete = () => {
            db.close();
          };
        };
      }),
    { ownerId, patternId },
  );
}

test("Story 10: opened PDF and notes are saved privately and cleared on sign-out", async ({
  page,
}) => {
  const unique = Date.now().toString(36);
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Username").pressSequentially(`offline_${unique}`);
  await page.getByLabel("Email").fill(`offline_${unique}@example.com`);
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const profileResponse = await page.request.get("/api/v1/users/me");
  expect(profileResponse.ok()).toBeTruthy();
  const owner = (await profileResponse.json()) as { id: number };

  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(`Offline sample ${unique}`);
  await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();

  const libraryResponse = await page.request.get("/api/v1/patterns");
  expect(libraryResponse.ok()).toBeTruthy();
  const library = (await libraryResponse.json()) as {
    items: { id: number; title: string }[];
  };
  const pattern = library.items.find((item) => item.title === `Offline sample ${unique}`);
  if (!pattern) throw new Error("The uploaded pattern was not found.");

  await createNoteProject(page, pattern.id);
  await page.goto(`/patterns/${String(pattern.id)}`);
  // Downloads are opt-in (Sprint 4 item 8): choose to keep this file on the device.
  await page.getByRole("button", { name: "Make available offline" }).click();
  await page.getByRole("button", { name: "Edit notes" }).click();
  await page.getByRole("button", { name: "Add a note for Test sewing project" }).click();
  await page
    .getByLabel("New note for Test sewing project, page 1")
    .fill("Remember the seam allowance");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Remember the seam allowance")).toBeVisible();

  await expect
    .poll(async () => savedCopy(page, owner.id, pattern.id))
    .toEqual({ pdfSize: expect.any(Number), noteBodies: ["Remember the seam allowance"] });
  const saved = await savedCopy(page, owner.id, pattern.id);
  expect(saved?.pdfSize).toBeGreaterThan(0);
  // A separate account ID must not be able to read this account's saved pattern.
  expect(await savedCopy(page, owner.id + 10000, pattern.id)).toBeNull();

  // Leave the reader so its PDF leaves the in-memory query cache, then reopen
  // through client-side navigation while offline. That exercises the IDB fallback.
  await page.getByRole("button", { name: "Pattern Library" }).click();
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole("link", { name: `Offline sample ${unique}` }).click();
  await expect(page.getByRole("heading", { name: `Offline sample ${unique}` })).toBeVisible();
  // Notes are always on show beside the PDF, offline too.
  await expect(
    page.getByRole("complementary", { name: "Test sewing project notes, page 1" }),
  ).toContainText("Remember the seam allowance");
  await page.context().setOffline(false);

  await page.goto("/patterns");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect.poll(async () => savedCopy(page, owner.id, pattern.id)).toBeNull();
});
