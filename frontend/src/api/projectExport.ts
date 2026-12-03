import { createZip } from "../lib/zip";
import { api, ApiError, unwrap, type Clip } from "./client";
import { fetchPatternFile } from "./patternFile";

const PAGE_SIZE = 100;

type ResultPage<T> = { items: T[]; total: number };

async function allItems<T>(read: (page: number) => Promise<ResultPage<T>>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await read(page);
    items.push(...result.items);
    if (items.length >= result.total) return items;
    if (result.items.length === 0) {
      throw new Error("The project changed during export. Please try again.");
    }
  }
}

function safeStem(name: string, fallback: string): string {
  const cleaned = name.normalize("NFC").replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, "_");
  // Cut by grapheme (what a person sees as one character) so an emoji or accented
  // letter is never split in half.
  const graphemes = Array.from(new Intl.Segmenter().segment(cleaned), (part) => part.segment);
  const stem =
    graphemes
      .slice(0, 56)
      .join("")
      .replace(/^[. ]+|[. ]+$/g, "") || fallback;
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i.test(stem) ? `_${stem}` : stem;
}

function uniqueEntry(folder: string, name: string, extension: string, used: Set<string>): string {
  let entry = `${folder}/${name}.${extension}`;
  for (let suffix = 2; used.has(entry.toLowerCase()); suffix++) {
    entry = `${folder}/${name} (${String(suffix)}).${extension}`;
  }
  used.add(entry.toLowerCase());
  return entry;
}

async function clipImage(
  pdf: import("../lib/pdf").PdfDocument,
  clip: Clip,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  const page = await pdf.getPage(clip.page_number);
  signal.throwIfAborted();
  const cropWidth = page.width * clip.width;
  const cropHeight = page.height * clip.height;
  const canvas = document.createElement("canvas");
  const task = page.render(canvas, (900 * cropWidth) / Math.max(cropWidth, cropHeight), clip);
  const cancel = () => {
    task.cancel();
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error("Empty clip image");

    // The whiteboard displays these same saved strokes over the PDF crop.
    context.scale(canvas.width / cropWidth, canvas.height / cropHeight);
    context.translate(-clip.x * page.width, -clip.y * page.height);
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const line of clip.strokes_snapshot) {
      const [[x = 0, y = 0] = [], ...rest] = line.points;
      if (line.points.length === 0) continue;
      context.beginPath();
      context.lineWidth = line.width * page.width;
      if (rest.length === 0) {
        context.fillStyle = line.color;
        context.arc(x * page.width, y * page.height, context.lineWidth / 2, 0, 2 * Math.PI);
        context.fill();
      } else {
        context.strokeStyle = line.color;
        context.moveTo(x * page.width, y * page.height);
        for (const [nextX = 0, nextY = 0] of rest)
          context.lineTo(nextX * page.width, nextY * page.height);
        context.stroke();
      }
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode the clip image"));
      }, "image/png");
    });
  } finally {
    signal.removeEventListener("abort", cancel);
    canvas.width = 0;
    canvas.height = 0;
  }
}

function attachmentError(name: string): ApiError {
  return new ApiError(
    409,
    "export_attachment_unavailable",
    `Couldn’t export “${name}”. Please try again.`,
  );
}

export async function exportProject(projectId: number, signal: AbortSignal) {
  const projectPath = { project_id: projectId };
  const project = unwrap(
    await api.GET("/api/v1/projects/{project_id}", { params: { path: projectPath }, signal }),
  );
  const [files, steps] = await Promise.all([
    allItems(async (page) =>
      unwrap(
        await api.GET("/api/v1/projects/{project_id}/patterns", {
          params: { path: projectPath, query: { page, page_size: PAGE_SIZE, sort: "created_at" } },
          signal,
        }),
      ),
    ),
    allItems(async (page) =>
      unwrap(
        await api.GET("/api/v1/projects/{project_id}/checklist-steps", {
          params: { path: projectPath, query: { page, page_size: PAGE_SIZE, sort: "position" } },
          signal,
        }),
      ),
    ),
  ]);

  const summary = [project.name, ""];
  if (steps.length) {
    summary.push(
      `Checklist (${String(steps.filter((step) => step.done).length)}/${String(steps.length)} complete)`,
    );
    for (const step of steps) summary.push(`[${step.done ? "x" : " "}] ${step.text}`);
    summary.push("");
  }
  if (!files.length) summary.push("No files are filed under this project.");

  const entries = new Map<string, Blob>();
  const used = new Set<string>();
  for (const filed of files) {
    signal.throwIfAborted();
    const patternPath = { pattern_id: filed.pattern_id };
    let pdf: Blob;
    let originalName = filed.pattern_title;
    try {
      const pattern = unwrap(
        await api.GET("/api/v1/patterns/{pattern_id}", { params: { path: patternPath }, signal }),
      );
      originalName = pattern.original_filename || filed.pattern_title;
      pdf = await fetchPatternFile(filed.pattern_id, signal);
      if (!(await pdf.slice(0, 1024).text()).includes("%PDF-")) throw new Error("Invalid PDF");
    } catch {
      signal.throwIfAborted();
      throw attachmentError(originalName);
    }
    const pdfEntry = uniqueEntry(
      "PDFs",
      safeStem(originalName.replace(/\.pdf$/i, ""), "Pattern"),
      "pdf",
      used,
    );
    entries.set(pdfEntry, pdf);
    summary.push(filed.pattern_title, `File: ${pdfEntry}`);
    if (filed.size) summary.push(`Size: ${filed.size}`);
    for (const material of filed.materials) {
      const quantity = [material.quantity, material.unit].filter(Boolean).join(" ");
      summary.push(`Material: ${material.name}${quantity ? ` (${quantity})` : ""}`);
    }
    if (filed.material_notes) summary.push(`Material notes: ${filed.material_notes}`);

    const [clips, notes] = await Promise.all([
      allItems(async (page) =>
        unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/clips", {
            params: {
              path: patternPath,
              query: { page, page_size: PAGE_SIZE, sort: "created_at" },
            },
            signal,
          }),
        ),
      ),
      allItems(async (page) =>
        unwrap(
          await api.GET("/api/v1/patterns/{pattern_id}/notes", {
            params: {
              path: patternPath,
              query: { page, page_size: PAGE_SIZE, project_id: projectId, sort: "page_number" },
            },
            signal,
          }),
        ),
      ),
    ]);
    for (const note of notes) summary.push(`Page ${String(note.page_number)} note: ${note.body}`);

    // A PDF can be shared with another project. Only clips explicitly filed in
    // this project belong in its export. Older, unassigned clips stay in the library.
    const projectClips = clips.filter((clip) => clip.project_id === projectId);
    if (projectClips.length) {
      const { openPdf } = await import("../lib/pdf");
      const load = openPdf(pdf);
      try {
        for (const clip of projectClips) {
          const label = clip.title || `Clip ${String(clip.id)} (page ${String(clip.page_number)})`;
          let image: Blob;
          try {
            image = await clipImage(await load.promise, clip, signal);
          } catch {
            signal.throwIfAborted();
            throw attachmentError(`${label} in ${originalName}`);
          }
          const entry = uniqueEntry("Clips", safeStem(label, "Clip"), "png", used);
          entries.set(entry, image);
          summary.push(`Clip: ${entry}`);
          if (clip.description) summary.push(clip.description);
        }
      } finally {
        load.destroy();
      }
    }
    summary.push("");
  }

  const archive = new Map([
    ["Project Summary.txt", new Blob([`${summary.join("\n")}\n`], { type: "text/plain" })],
    ...entries,
  ]);
  return {
    filename: `${safeStem(project.name, "Project")}.zip`,
    file: await createZip(archive, signal),
  };
}
