import { expect, type Page } from "@playwright/test";

/** File a PDF in a real project before creating its PDF-owned notes. */
export async function createNoteProject(page: Page, patternId: number): Promise<void> {
  const response = await page.request.post(`/api/v1/patterns/${String(patternId)}/projects`, {
    data: { name: "Test sewing project" },
  });
  expect(response.status()).toBe(201);
}
