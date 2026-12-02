/// <reference lib="dom" />

import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const letter = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">
  <rect width="640" height="640" fill="#344259"/>
  <rect x="150" y="100" width="340" height="440" fill="#f6f1e5"/>
  <text x="188" y="158" font-size="30" fill="#241e19">Letter document</text>
  <path d="M190 207h240m-240 32h205m-205 32h230m-230 32h175" stroke="#241e19" stroke-width="5"/>
</svg>`;

const sewingPattern = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="620">
  <rect width="700" height="620" fill="#503b47"/>
  <g transform="rotate(-9 350 310)">
    <path d="M140 110 L560 90 L535 502 L165 520 Z" fill="#ffefcb"/>
    <path d="M210 160 Q207 255 270 240 L335 175 L478 222 Q390 340 477 448 L239 451 Z" fill="none" stroke="#68446a" stroke-width="5" stroke-dasharray="15 5"/>
    <path d="M255 272l134 114m-81-136l-61 138m112-87h72m-46-44v132" stroke="#367c72" stroke-width="4"/>
    <text x="295" y="444" font-size="28" fill="#4c3b41">Cut on fold</text>
  </g>
</svg>`;

const noEdges = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
  <defs><linearGradient id="fade"><stop stop-color="#ccd8ed"/><stop offset="1" stop-color="#edf4dd"/></linearGradient></defs>
  <rect width="640" height="480" fill="url(#fade)"/>
</svg>`;

async function openScanner(page: Page) {
  const run = randomUUID().slice(0, 12);
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByRole("textbox", { name: "Username" }).fill(`scan_${run}`);
  await page.getByLabel("Email").fill(`scan_${run}@example.com`);
  await page.getByLabel("Password").fill("ScanWithAValidPassword1!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: /My (patterns|library)/ })).toBeVisible();
  await page.getByRole("button", { name: "Scan Document", exact: true }).click();
  return page.getByRole("dialog", { name: "Scan Document" });
}

async function activatePreview(dialog: Locator) {
  const start = dialog.getByRole("button", { name: "Start preview" });
  const capture = dialog.getByRole("button", { name: "Capture page" });
  await expect(start.or(capture)).toBeVisible();
  if (await start.isVisible()) await start.click();
}

async function choosePhoto(page: Page, svg: string, name: string) {
  const jpeg = await page.evaluate(async (source) => {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable.");
    context.drawImage(img, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.96).split(",")[1] ?? "";
  }, svg);
  await page.getByLabel("Choose photo").setInputFiles({
    name,
    mimeType: "image/jpeg",
    buffer: Buffer.from(jpeg, "base64"),
  });
}

test("captures a low-contrast page and saves reordered photo pages through the PDF upload", async ({
  page,
  browserName,
}) => {
  // Use a real video stream sourced from a static canvas, which simulates a held-still page.
  await page.addInitScript(
    (sample) => {
      Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices), "getUserMedia", {
        value: async () => {
          const image = new Image();
          image.src = `data:image/svg+xml,${encodeURIComponent(sample)}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const stream = canvas.captureStream(15);
          const context = canvas.getContext("2d");
          const frame = window.setInterval(() => {
            if (stream.active) context?.drawImage(image, 0, 0);
            else window.clearInterval(frame);
          }, 66);
          return stream;
        },
      });
    },
    letter.replace("#344259", "#d5d0c4"),
  );
  const dialog = await openScanner(page);
  let preview = dialog.getByRole("img", { name: "Corrected page preview" });
  const start = dialog.getByRole("button", { name: "Start preview" });
  await expect(start.or(preview)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(preview).toBeVisible();
  // The cropped preview has letter proportions and excludes most of the blue background.
  const paper = await preview.evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const pixel = canvas.getContext("2d")?.getImageData(12, 12, 1, 1).data;
    return { ratio: canvas.width / canvas.height, red: pixel?.[0] ?? 0 };
  });
  expect(paper.ratio).toBeCloseTo(8.5 / 11, 1);
  expect(paper.red).toBeGreaterThan(210);
  await dialog.getByRole("button", { name: "Keep page" }).click();
  await expect(dialog.getByRole("heading", { name: "Document preview (1 page)" })).toBeVisible();

  await page.setViewportSize({ width: 1080, height: 810 });
  await dialog.getByRole("button", { name: "Add page" }).click();
  // Headless WebKit can play the first canvas stream but may stall on a
  // replacement stream. Import the second page there to exercise the save flow.
  if (browserName === "webkit") {
    await choosePhoto(page, letter, "discarded-page.jpg");
  } else {
    await activatePreview(dialog);
    await dialog.getByRole("button", { name: "Auto capture" }).click();
    await dialog.getByRole("button", { name: "Capture page" }).click();
  }
  await expect(dialog.getByRole("img", { name: "Corrected page preview" })).toBeVisible();
  await dialog.getByRole("button", { name: "Retake" }).click();
  if (browserName !== "webkit") {
    await activatePreview(dialog);
    await expect(dialog.getByRole("button", { name: "Auto capture" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  }
  await choosePhoto(page, sewingPattern, "pattern-photo.jpg");
  preview = dialog.getByRole("img", { name: "Corrected page preview" });
  await expect(preview).toBeVisible();
  const before = await preview.evaluate((node) => (node as HTMLCanvasElement).width);
  await dialog.getByRole("button", { name: "Rotate right" }).click();
  await expect
    .poll(() => preview.evaluate((node) => (node as HTMLCanvasElement).height))
    .toBe(before);
  await dialog.getByLabel("Filter").selectOption("gray");
  await dialog.getByRole("button", { name: "Enhance readability" }).click();
  await dialog.getByRole("button", { name: "Keep page" }).click();

  await dialog.getByRole("button", { name: "Move page 2 earlier" }).click();
  const ordered = dialog.getByRole("img", { name: "Scanned page 1" });
  await expect
    .poll(() => ordered.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(dialog.getByRole("button", { name: "Preview page 1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByLabel("Document name").fill("Scan acceptance sample");
  await dialog.getByRole("button", { name: "Add to Library" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Added “Scan acceptance sample” to your library/)).toBeVisible();
  await page.getByRole("textbox", { name: "Search library" }).fill("Scan acceptance sample");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("link", { name: "Scan acceptance sample" }).click();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  const patternPath = new URL(page.url()).pathname;
  const download = await page.request.get(`/api/v1${patternPath}/file`);
  expect(download.ok()).toBeTruthy();
  expect(download.headers()["content-type"]).toContain("application/pdf");
  expect((await download.body()).subarray(0, 5).toString()).toBe("%PDF-");

  async function renderedRatio(number: "1" | "2") {
    const figure = page.getByRole("figure", { name: `Page ${number} of 2` });
    const canvas = figure.locator("canvas").first();
    const read = () =>
      canvas.evaluate((node) => {
        const image = node as HTMLCanvasElement;
        return image.height ? image.width / image.height : 0;
      });
    await figure.scrollIntoViewIfNeeded();
    await expect.poll(read).toBeGreaterThan(0);
    return read();
  }

  const firstRatio = await renderedRatio("1");
  const secondRatio = await renderedRatio("2");
  expect(secondRatio).toBeCloseTo(8.5 / 11, 1);
  expect(firstRatio).toBeGreaterThan(secondRatio + 0.1);
});

test("uses manual crop handles and deletes a page after denied camera access", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices), "getUserMedia", {
      value: () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")),
    });
  });
  const dialog = await openScanner(page);
  await expect(dialog.getByText(/camera access was denied/i)).toBeVisible();
  await choosePhoto(page, noEdges, "no-boundary.jpg");
  const corner = dialog.getByRole("button", { name: "Top left crop corner" });
  await expect(corner).toBeVisible();
  await corner.press("Shift+ArrowRight");
  await corner.press("Shift+ArrowDown");
  await expect(corner).toHaveCSS("left", /^[1-9]/);
  await dialog.getByRole("button", { name: "Apply crop" }).click();
  await dialog.getByLabel("Filter").selectOption("mono");
  await dialog.getByRole("button", { name: "Keep page" }).click();
  await dialog.getByRole("button", { name: "Delete page 1" }).click();
  await expect(dialog.getByRole("button", { name: "Add to Library" })).toBeDisabled();
});

test("retains a large photo scan when saving fails and saves it on retry", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices), "getUserMedia", {
      value: () => Promise.reject(new DOMException("No camera", "NotFoundError")),
    });
  });
  const dialog = await openScanner(page);
  const large = letter.replace(
    'width="640" height="640">',
    'width="4000" height="4000" viewBox="0 0 640 640">',
  );
  await choosePhoto(page, large, "large-photo.jpg");
  await expect(dialog.getByRole("img", { name: "Corrected page preview" })).toBeVisible();
  await dialog.getByRole("button", { name: "Keep page" }).click();
  await dialog.getByLabel("Document name").fill("Large scanned pattern");

  const uploadUrl = "**/api/v1/patterns";
  await page.route(
    uploadUrl,
    (route) =>
      route.fulfill({
        status: 503,
        json: { code: "service_unavailable", detail: "Simulated upload failure. Try again." },
      }),
    { times: 1 },
  );
  const save = dialog.getByRole("button", { name: "Add to Library" });
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Simulated upload failure");
  await expect(dialog.getByRole("img", { name: "Scanned page 1" })).toBeVisible();
  await expect(dialog.getByLabel("Document name")).toHaveValue("Large scanned pattern");
  await save.click();
  await expect(dialog).toBeHidden();
  await page.getByRole("link", { name: "Large scanned pattern" }).click();
  await expect(page.getByRole("figure", { name: "Page 1 of 1" })).toBeVisible();
});
