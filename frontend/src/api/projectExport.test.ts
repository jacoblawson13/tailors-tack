/**
 * Export Project (SCRUM-32). The real export runs against the MSW fake API and
 * the real ZIP writer. Only two things are replaced: PDF.js (jsdom cannot run it,
 * see src/test/fakePdf.ts) and the canvas's drawing surface, which jsdom lacks.
 */
import { http, HttpResponse } from "msw";

import { ApiError } from "./client";
import { exportProject } from "./projectExport";
import {
  fake,
  seedClip,
  seedFiled,
  seedNote,
  seedOwnProject,
  seedPatterns,
  seedSteps,
  seedUser,
} from "../test/handlers";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

const PNG = "png-bytes";

/** What the ZIP holds: each entry's name and its text. */
async function unzip(zip: Blob): Promise<Map<string, string>> {
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const decoder = new TextDecoder();
  const entries = new Map<string, string>();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength;
    entries.set(
      decoder.decode(bytes.slice(nameStart, dataStart)),
      decoder.decode(bytes.slice(dataStart, dataStart + size)),
    );
    offset = dataStart + size;
  }
  return entries;
}

/** A canvas that can draw and encode, as in a real browser. */
function stubCanvas({ draws = true } = {}) {
  const context = {
    scale: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => (draws ? context : null) as unknown as RenderingContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob([PNG], { type: "image/png" }));
  });
  return context;
}

/** A signed-in sewist with one project holding one PDF. */
function seedProjectWithFile(original_filename = "Wrap Dress.pdf") {
  const user = seedUser();
  seedPatterns(1, user.id);
  const [pattern] = fake.patterns;
  if (!pattern) throw new Error("No pattern was seeded");
  pattern.title = "Wrap dress";
  pattern.original_filename = original_filename;
  const project = seedOwnProject(user.id, { name: "Summer outfit" });
  const filed = seedFiled(project.id, pattern.id, "12");
  return { user, pattern, project, filed };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the export to fail");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("exportProject", () => {
  it("packs the summary, the original PDF and this project's clips into one ZIP", async () => {
    const { project, pattern, filed } = seedProjectWithFile();
    filed.materials = [
      { id: 1, name: "Linen", position: 1, quantity: "2.5", unit: "yd" },
      { id: 2, name: "Buttons", position: 2, quantity: null, unit: null },
    ];
    filed.material_notes = "Prewash the linen";
    seedSteps(project.id, [{ text: "Buy fabric", done: true }, "Cut pieces"]);
    seedNote(pattern.id, { project_id: project.id, page_number: 3, body: "Lengthen hem 2 in" });
    seedNote(pattern.id, { body: "A note from another project" });
    seedClip(pattern.id, {
      project_id: project.id,
      title: "Size chart",
      description: "Measure twice",
      strokes_snapshot: [
        { color: "#d81b60", width: 0.004, points: [[0.2, 0.3]] },
        {
          color: "#d81b60",
          width: 0.004,
          points: [
            [0.2, 0.3],
            [0.4, 0.5],
          ],
        },
      ],
    });
    seedClip(pattern.id, { project_id: null, title: "Library clip" });
    const context = stubCanvas();

    const { filename, file } = await exportProject(project.id, new AbortController().signal);

    expect(filename).toBe("Summer outfit.zip");
    expect(file.type).toBe("application/zip");
    const entries = await unzip(file);
    expect([...entries.keys()]).toEqual([
      "Project Summary.txt",
      "PDFs/Wrap Dress.pdf",
      "Clips/Size chart.png",
    ]);
    expect(entries.get("PDFs/Wrap Dress.pdf")).toContain("%PDF-");
    expect(entries.get("Clips/Size chart.png")).toBe(PNG);
    expect(entries.get("Project Summary.txt")).toBe(
      [
        "Summer outfit",
        "",
        "Checklist (1/2 complete)",
        "[x] Buy fabric",
        "[ ] Cut pieces",
        "",
        "Wrap dress",
        "File: PDFs/Wrap Dress.pdf",
        "Size: 12",
        "Material: Linen (2.5 yd)",
        "Material: Buttons",
        "Material notes: Prewash the linen",
        "Page 3 note: Lengthen hem 2 in",
        "Clip: Clips/Size chart.png",
        "Measure twice",
        "",
        "",
      ].join("\n"),
    );
    // A one-point line is a dot; a longer line is stroked.
    expect(context.arc).toHaveBeenCalledTimes(1);
    expect(context.stroke).toHaveBeenCalledTimes(1);
  });

  it("says so when no files are filed under the project", async () => {
    const user = seedUser();
    const project = seedOwnProject(user.id, { name: "Empty" });

    const { file } = await exportProject(project.id, new AbortController().signal);

    const entries = await unzip(file);
    expect([...entries.keys()]).toEqual(["Project Summary.txt"]);
    expect(entries.get("Project Summary.txt")).toBe(
      "Empty\n\nNo files are filed under this project.\n",
    );
  });

  it("gives entries safe, unique names that open on every system", async () => {
    const { user, project, pattern } = seedProjectWithFile("con.pdf");
    seedPatterns(1, user.id);
    const second = fake.patterns.at(-1);
    if (!second || second === pattern) throw new Error("No second pattern was seeded");
    second.original_filename = "CON.pdf";
    seedFiled(project.id, second.id);
    seedClip(pattern.id, { project_id: project.id, title: 'Front: "A"?' });
    seedClip(pattern.id, { project_id: project.id, title: null, page_number: 2 });
    stubCanvas();

    const { file } = await exportProject(project.id, new AbortController().signal);

    const names = [...(await unzip(file)).keys()];
    expect(names).toContain("PDFs/_con.pdf");
    expect(names).toContain("PDFs/_CON (2).pdf");
    expect(names).toContain("Clips/Front_ _A__.png");
    expect(names.some((name) => /^Clips\/Clip \d+ \(page 2\)\.png$/.test(name))).toBe(true);
  });

  it("names the PDF it could not download, so the person can try again", async () => {
    const { project, pattern } = seedProjectWithFile();
    server.use(
      http.get(`*/api/v1/patterns/${String(pattern.id)}/file`, () =>
        HttpResponse.json(
          { code: "file_storage_unavailable", detail: "Try later." },
          { status: 503 },
        ),
      ),
    );

    const error = await rejection(exportProject(project.id, new AbortController().signal));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "export_attachment_unavailable",
      message: "Couldn’t export “Wrap Dress.pdf”. Please try again.",
    });
  });

  it("refuses a download that is not really a PDF", async () => {
    const { project, pattern } = seedProjectWithFile();
    server.use(
      http.get(
        `/api/v1/patterns/${String(pattern.id)}/file`,
        () =>
          new HttpResponse("<html>sign in</html>", { headers: { "Content-Type": "text/html" } }),
      ),
    );

    const error = await rejection(exportProject(project.id, new AbortController().signal));

    expect(error).toMatchObject({ code: "export_attachment_unavailable" });
  });

  it("names the clip it could not draw", async () => {
    const { project, pattern } = seedProjectWithFile();
    seedClip(pattern.id, { project_id: project.id, title: "Pocket" });
    stubCanvas({ draws: false });

    const error = await rejection(exportProject(project.id, new AbortController().signal));

    expect(error).toMatchObject({
      code: "export_attachment_unavailable",
      message: "Couldn’t export “Pocket in Wrap Dress.pdf”. Please try again.",
    });
  });

  it("stops with an AbortError, not a file error, when the export is cancelled", async () => {
    const { project } = seedProjectWithFile();
    const controller = new AbortController();
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        controller.abort();
        return new HttpResponse("%PDF-1.7\n");
      }),
    );

    const error = await rejection(exportProject(project.id, controller.signal));

    expect(error).toHaveProperty("name", "AbortError");
  });

  it("reads every page of a long checklist", async () => {
    const { project } = seedProjectWithFile();
    seedSteps(
      project.id,
      Array.from({ length: 101 }, (_, index) => `Step ${String(index + 1)}`),
    );

    const { file } = await exportProject(project.id, new AbortController().signal);

    const summary = (await unzip(file)).get("Project Summary.txt") ?? "";
    expect(summary).toContain("Checklist (0/101 complete)");
    expect(summary).toContain("[ ] Step 101");
  });

  it("asks for a retry when the project shrinks while it is being read", async () => {
    const { project } = seedProjectWithFile();
    server.use(
      http.get("*/api/v1/projects/:id/checklist-steps", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return HttpResponse.json({ items: [], total: 5, page, page_size: 100 });
      }),
    );

    await expect(exportProject(project.id, new AbortController().signal)).rejects.toThrow(
      "The project changed during export. Please try again.",
    );
  });
});
