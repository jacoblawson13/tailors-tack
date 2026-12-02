import type { ScanPage } from "./image";

/**
 * Each page contains one standard JPEG XObject. Keeping the source JPEG as a Blob
 * avoids base64 expansion and avoids decoding it again to assemble the PDF.
 */
export function scanPdf(pages: readonly ScanPage[], title: string) {
  if (pages.length === 0) throw new Error("Add a page before creating a PDF.");
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const offsets: number[] = [0];
  let position = 0;
  function append(part: string | Blob) {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    parts.push(bytes);
    position += bytes instanceof Blob ? bytes.size : bytes.byteLength;
  }
  function object(id: number, body: string, stream?: string | Blob) {
    offsets[id] = position;
    append(`${String(id)} 0 obj\n${body}\n`);
    if (stream !== undefined) {
      append("stream\n");
      append(stream);
      append("\nendstream\n");
    }
    append("endobj\n");
  }

  append("%PDF-1.4\n%âãÏÓ\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const children = pages.map((_, i) => `${String(3 + 3 * i)} 0 R`).join(" ");
  object(2, `<< /Type /Pages /Count ${String(pages.length)} /Kids [${children}] >>`);
  pages.forEach(({ jpeg, width, height }, index) => {
    const pageId = 3 + index * 3;
    // Fit the page into a portrait or landscape Letter envelope, with the image
    // filling the media box at its own aspect ratio.
    const scale =
      width > height ? Math.min(792 / width, 612 / height) : Math.min(612 / width, 792 / height);
    const w = (width * scale).toFixed(3);
    const h = (height * scale).toFixed(3);
    const paint = `q\n${w} 0 0 ${h} 0 0 cm\n/Scan Do\nQ\n`;
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Scan ${String(pageId + 1)} 0 R >> >> /Contents ${String(pageId + 2)} 0 R >>`,
    );
    object(
      pageId + 1,
      `<< /Type /XObject /Subtype /Image /Width ${String(width)} /Height ${String(height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${String(jpeg.size)} >>`,
      jpeg,
    );
    object(pageId + 2, `<< /Length ${String(paint.length)} >>`, paint);
  });
  const xref = position;
  append(`xref\n0 ${String(offsets.length)}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, "0")} 00000 n \n`);
  append(
    `trailer\n<< /Size ${String(offsets.length)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`,
  );
  const filename = title.replace(/[\\/]/g, "-").replace(/\.pdf$/i, "") || "Scanned document";
  return new File(parts, `${filename}.pdf`, { type: "application/pdf" });
}
