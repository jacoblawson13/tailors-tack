import { expect, test } from "@playwright/test";

/** Verify the real production build can boot in a new tab without the network. */
test("Story 10: the application shell loads after Safari is closed while offline", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000); // Installation may pre-cache PDF.js rendering assets.
  await page.goto("/sign-in");

  // Assert that installation and takeover really completed. Otherwise the browser's
  // ordinary HTTP cache could mask a missing service worker.
  await expect
    .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
      timeout: 45_000,
    })
    .toBe(true);

  await page.close();
  await context.setOffline(true);
  const offlinePage = await context.newPage();
  // Use a fresh URL so the document itself cannot have been HTTP-cached.
  await offlinePage.goto(`/patterns?offline_boot=${String(Date.now())}`);
  await expect(offlinePage.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(offlinePage.getByRole("link", { name: "Tailor’s Tack" })).toBeVisible();
  await context.setOffline(false);
});
