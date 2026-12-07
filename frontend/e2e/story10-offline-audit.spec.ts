/// <reference lib="dom" />

import { createNoteProject } from "./fixtures/noteProject";

import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const twoPagePdf = fileURLToPath(new URL("./fixtures/story10-two-page.pdf", import.meta.url));

async function createAccount(page: Page, suffix: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Username").fill(`audit_${suffix}`);
  await page.getByLabel("Email").fill(`audit_${suffix}@example.com`);
  await page.getByLabel("Password").fill("knit2purl2!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
}

async function changePage(page: Page, target: number): Promise<void> {
  const more = page.getByRole("button", { name: "More", exact: true });

  if ((await more.getAttribute("aria-expanded")) !== "true") {
    await more.click();
  }

  await page.getByRole("textbox", { name: "Go to page" }).fill(String(target));
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: `Test sewing project notes, page ${String(target)}` }),
  ).toBeVisible();
}

async function addNote(page: Page, pageNumber: number, content: string): Promise<void> {
  await page.getByRole("button", { name: "Add a note for Test sewing project" }).click();
  await page
    .getByLabel(`New note for Test sewing project, page ${String(pageNumber)}`)
    .fill(content);
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText(content)).toBeVisible();
}

async function savedNoteBodies(page: Page, ownerId: number, patternId: number): Promise<string[]> {
  return page.evaluate(
    ({ ownerId, patternId }) =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open("tailors-tac-offline", 3);
        request.onerror = () => {
          reject(request.error ?? new Error("Offline DB unavailable."));
        };
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction("saved-patterns", "readonly");
          const record = transaction.objectStore("saved-patterns").get([ownerId, patternId]);
          record.onerror = () => {
            reject(record.error ?? new Error("Offline copy unavailable."));
          };
          record.onsuccess = () => {
            const value = record.result as { notes: { body: string }[] } | undefined;
            resolve(value?.notes.map((note) => note.body) ?? []);
          };
          transaction.oncomplete = () => {
            db.close();
          };
        };
      }),
    { ownerId, patternId },
  );
}

test("AT-10.3: notes on both pages survive a full offline reopen", async ({ page, context }) => {
  test.setTimeout(90_000);
  const unique = `multipage_${Date.now().toString(36)}`;
  const title = `Two page offline ${unique}`;
  const firstNote = `First-page allowance ${unique}`;
  const secondNote = `Second-page hem ${unique}`;
  await createAccount(page, unique);
  const me = await page.request.get("/api/v1/users/me");
  expect(me.ok()).toBe(true);
  const { id: ownerId } = (await me.json()) as { id: number };

  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("File", { exact: true }).setInputFiles(twoPagePdf);
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
  const listResponse = await page.request.get("/api/v1/patterns");
  expect(listResponse.ok()).toBe(true);
  const library = (await listResponse.json()) as { items: { id: number; title: string }[] };
  const found = library.items.find((item) => item.title === title);
  if (!found) throw new Error("New test pattern was not found.");

  await createNoteProject(page, found.id);
  await page.goto(`/patterns/${String(found.id)}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  // Downloads are opt-in (Sprint 4 item 8): choose to keep this file on the device.
  await page.getByRole("button", { name: "Make available offline" }).click();
  await page.getByRole("button", { name: "Edit notes" }).click();
  await addNote(page, 1, firstNote);
  await changePage(page, 2);
  await addNote(page, 2, secondNote);
  await expect
    .poll(async () => savedNoteBodies(page, ownerId, found.id))
    .toEqual([firstNote, secondNote]);
  await changePage(page, 1);
  await expect
    .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
      timeout: 45_000,
    })
    .toBe(true);

  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.goto(`/patterns?multi_page_offline=${unique}`);
  await reopened.getByRole("link", { name: title }).click();
  await expect(reopened.getByRole("heading", { name: title })).toBeVisible();
  // Notes are always on show; offline there is no Edit notes to turn on.
  await expect(reopened.getByRole("button", { name: "Edit notes" })).toHaveCount(0);
  await expect(reopened.getByText(firstNote)).toBeVisible();
  await changePage(reopened, 2);
  await expect(reopened.getByText(secondNote)).toBeVisible();
  const offlineNotices = reopened.getByText("Notes are read-only while offline.");

  await expect(offlineNotices).toHaveCount(2);
  await expect(offlineNotices.filter({ visible: true }).first()).toBeVisible();
  await expect(
    reopened.getByRole("button", { name: "Add a note for Test sewing project" }),
  ).toHaveCount(0);
  await context.setOffline(false);
});

test("offline storage unavailable: the reader does not offer a download it can't keep", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
  });
  const unique = `no_store_${Date.now().toString(36)}`;
  const title = `Storage unavailable ${unique}`;
  await createAccount(page, unique);
  await page.goto("/patterns/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("File", { exact: true }).setInputFiles(twoPagePdf);
  await page.getByRole("radio", { name: "Just this file (no folder)" }).check();
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Pattern Library" })).toBeVisible();
  const listResponse = await page.request.get("/api/v1/patterns");
  expect(listResponse.ok()).toBe(true);
  const library = (await listResponse.json()) as { items: { id: number; title: string }[] };
  const found = library.items.find((item) => item.title === title);
  if (!found) throw new Error("New test pattern was not found.");
  await page.goto(`/patterns/${String(found.id)}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("can’t keep files for offline reading");
  await expect(page.getByRole("button", { name: "Make available offline" })).toHaveCount(0);
});
