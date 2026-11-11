import { createNoteProject } from "./fixtures/noteProject";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const samplePdf = fileURLToPath(new URL("./fixtures/sample-pattern.pdf", import.meta.url));

/**
 * Story 1's happy path plus opening a PDF and clipping it, end to end through nginx, the backend, the database,
 * and the PDF volume. A unique username per run means the test can run
 * against a stack that already has data in it.
 */
test("sign up, upload a pattern, open it, clip it, arrange it, sign out, sign back in", async ({
  page,
}) => {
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
    await page.getByLabel("Username").pressSequentially(username);
    await page.getByLabel("Email").fill(`${username}@example.com`);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    const profileResponse = await page.request.get("/api/v1/users/me");
    expect(profileResponse.ok()).toBeTruthy();
    expect((await profileResponse.json()) as { username: string }).toMatchObject({ username });
  });

  await test.step("upload a PDF and see it in the library", async () => {
    await page.getByRole("link", { name: "Upload your first file" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Designer (optional)").fill("Smoke Test Designs");
    await page.getByLabel("File", { exact: true }).setInputFiles(samplePdf);
    await page.getByRole("button", { name: "Upload" }).click();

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
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(page.getByText("200%")).toBeVisible();
    await expect
      .poll(async () => Number(await canvas.getAttribute("width")))
      .toBeGreaterThanOrEqual(fitted * 2 - 1);
    await page.getByRole("button", { name: "Fit width" }).click();
  });

  await test.step("clip part of the page and see it drawn in the Clips view", async () => {
    await page.getByRole("button", { name: "Clip an area" }).click();
    const area = page.getByRole("application", { name: "Select an area on page 1" });
    await area.scrollIntoViewIfNeeded();
    const box = await area.boundingBox();
    if (!box) throw new Error("Page 1 is not on screen.");
    // Start well below the page's top edge, which can sit under the sticky toolbar.
    const top = Math.max(box.y, 0) + 250;
    await page.mouse.move(box.x + box.width * 0.1, top);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, top + 150, { steps: 5 });
    await page.mouse.up();
    await page.getByLabel("Clip title (optional)").fill("Yardage");
    await page.getByRole("button", { name: "Save clip" }).click();
    await expect(page.getByText("Clip saved. Switch to Clips to see it.")).toBeVisible();

    // A new clip waits in the sidebar; she drags it onto the board.
    await page.getByRole("button", { name: "Clips" }).click();
    await page.getByRole("button", { name: "Whiteboard" }).click();
    await expect(page.getByRole("button", { name: "Add Yardage to board" })).toBeVisible();
    const picture = page.getByTitle("Drag Yardage onto the board");
    await picture.scrollIntoViewIfNeeded();
    const from = await picture.boundingBox();
    const board = await page.getByRole("list", { name: "Whiteboard" }).boundingBox();
    if (!from || !board) throw new Error("The sidebar or the board is not on screen.");
    await page.mouse.move(from.x + 10, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(board.x + 60, board.y + 60, { steps: 8 });
    await page.mouse.up();

    const clip = page.getByRole("button", { name: "Yardage, page 1" });
    await expect(clip).toBeVisible();
    await expect(page.getByText("✓ On board")).toBeVisible();
    // The picture is drawn from the PDF once the page loads.
    await expect(clip.locator("canvas")).toHaveAttribute("width", /^[1-9]\d*$/);
  });

  await test.step("drag the clip on the whiteboard and find it there after a reload", async () => {
    const clip = page.getByRole("button", { name: "Yardage, page 1" });
    const spot = page.getByRole("listitem").filter({ has: clip });
    const left = parseFloat(await spot.evaluate((el) => getComputedStyle(el).left));
    const top = parseFloat(await spot.evaluate((el) => getComputedStyle(el).top));
    const box = await clip.boundingBox();
    if (!box) throw new Error("The clip is not on screen.");
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 200, start.y + 120, { steps: 5 });
    await page.mouse.up();
    await expect(spot).toHaveCSS("left", `${String(left + 200)}px`);
    await expect(spot).toHaveCSS("top", `${String(top + 120)}px`);

    await page.reload();
    await page.getByRole("button", { name: "Clips" }).click();
    await page.getByRole("button", { name: "Whiteboard" }).click();
    await expect(spot).toHaveCSS("left", `${String(left + 200)}px`);
    await page.getByRole("button", { name: "My library" }).click();
    await page
      .getByRole("dialog", { name: "Save your place?" })
      .getByRole("button", { name: "Leave", exact: true })
      .click();
  });

  await test.step("add a note to the page and find it in the sidebar after a reload", async () => {
    await page.getByRole("link", { name: title }).click();

    await page.getByRole("button", { name: "File", exact: true }).click();

    // Switching to File must visibly select the file view.
    await expect(page.getByRole("button", { name: "File", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const libraryResponse = await page.request.get("/api/v1/patterns");
    expect(libraryResponse.ok()).toBe(true);
    const library = (await libraryResponse.json()) as { items: { id: number; title: string }[] };
    const pattern = library.items.find((item) => item.title === title);
    if (!pattern) throw new Error("Smoke-test pattern is missing from the library.");
    await createNoteProject(page, pattern.id);

    // Creating a project must not switch the reader back to Clips.
    await expect(page.getByRole("button", { name: "File", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The selected view must also be persisted before reloading.
    await expect
      .poll(() =>
        page.evaluate(
          (id) => localStorage.getItem(`pattern-clipper:pattern:${String(id)}:view`),
          pattern.id,
        ),
      )
      .toBe("pdf");

    await page.reload();

    await page.getByRole("button", { name: "Edit notes" }).click();
    const notes = page.getByRole("complementary", { name: "Test sewing project notes, page 1" });
    await expect(notes.getByText("No Test sewing project notes on this page.")).toBeVisible();
    await notes.getByRole("button", { name: "Add a note for Test sewing project" }).click();
    await notes
      .getByLabel("New note for Test sewing project, page 1")
      .fill("Used a 1 cm seam allowance");
    await notes.getByRole("button", { name: "Save note" }).click();
    await expect(notes.getByText("Note saved.")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "Edit notes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(notes.getByText("Used a 1 cm seam allowance")).toBeVisible();
    await page.getByRole("button", { name: "My library" }).click();
    await page
      .getByRole("dialog", { name: "Save your place?" })
      .getByRole("button", { name: "Leave", exact: true })
      .click();
  });

  await test.step("draw a line on the page and find it there after a reload", async () => {
    await page.getByRole("link", { name: title }).click();
    await page.getByRole("button", { name: "Draw" }).click();
    await expect(page.getByRole("button", { name: "Next page" })).toBeVisible();
    const surface = page.getByRole("application", { name: "Draw on page 1" });
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox();
    if (!box) throw new Error("Page 1 is not on screen.");
    // Start well below the page's top edge, which can sit under the sticky toolbar.
    const top = Math.max(box.y, 0) + 300;
    await page.mouse.move(box.x + box.width * 0.2, top);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, top + 80, { steps: 8 });
    await page.mouse.up();
    const drawings = page.getByRole("img", { name: "Drawings on page 1: 1 line" });
    await expect(drawings).toBeVisible();

    await page.reload();
    await expect(drawings).toBeVisible();
    await expect(drawings.locator("polyline")).toHaveCount(1);
    await page.getByRole("button", { name: "My library" }).click();
    await page
      .getByRole("dialog", { name: "Save your place?" })
      .getByRole("button", { name: "Leave", exact: true })
      .click();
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
