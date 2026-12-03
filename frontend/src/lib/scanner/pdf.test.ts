import { describe, expect, it } from "vitest";

import { scanPdf } from "./pdf";
import type { ScanPage } from "./image";

function page(width: number, height: number, marker: number): ScanPage {
  return {
    width,
    height,
    jpeg: new Blob([new Uint8Array([0xff, 0xd8, marker, 0xff, 0xd9])], {
      type: "image/jpeg",
    }),
  };
}

async function bytes(file: File) {
  return new Uint8Array(await file.arrayBuffer());
}

// Decode with latin1: one decoded character corresponds to one PDF byte, even
// for the binary PDF signature and the unmodified embedded JPEG streams.
function pdfText(buffer: Uint8Array) {
  return new TextDecoder("latin1").decode(buffer);
}

describe("scanned PDF creation", () => {
  it("rejects an empty scan rather than producing a malformed document", () => {
    expect(() => scanPdf([], "Empty")).toThrow("Add a page before creating a PDF.");
  });

  it("creates a real PDF File with independently referenced JPEG pages", async () => {
    const output = scanPdf([page(612, 792, 0x41), page(792, 612, 0x42)], "Sewing pages");
    expect(output).toBeInstanceOf(File);
    expect(output.name).toBe("Sewing pages.pdf");
    expect(output.type).toBe("application/pdf");

    const buffer = await bytes(output);
    const text = pdfText(buffer);
    expect(text).toMatch(/^%PDF-1\.4\n/);
    expect(text).toContain("/Type /Pages /Count 2 /Kids [3 0 R 6 0 R]");
    expect(text).toContain("/Type /Page /Parent 2 0 R");
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(2);
    expect(text).toContain("/Width 612 /Height 792");
    expect(text).toContain("/Width 792 /Height 612");
    expect(text).toContain("/Scan 4 0 R");
    expect(text).toContain("/Scan 7 0 R");
    expect(text).toContain("/Contents 5 0 R");
    expect(text).toContain("/Contents 8 0 R");
    expect(text).toContain("/Count 2");
    expect(text).toMatch(/%%EOF\n$/);
    // Both JPEGs are embedded byte-for-byte, not decoded or base64-encoded.
    expect(text).toContain(String.fromCharCode(0xff, 0xd8, 0x41, 0xff, 0xd9));
    expect(text).toContain(String.fromCharCode(0xff, 0xd8, 0x42, 0xff, 0xd9));
  });

  it("calculates xref offsets in bytes (including the non-ASCII PDF header)", async () => {
    const buffer = await bytes(scanPdf([page(500, 900, 0x47)], "Offsets"));
    const text = pdfText(buffer);
    const trailer = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
    expect(trailer).not.toBeNull();
    const xrefOffset = Number(trailer?.[1]);
    expect(text.slice(xrefOffset, xrefOffset + 5)).toBe("xref\n");
    const xref = text.slice(xrefOffset);
    expect(xref).toContain("0 6\n0000000000 65535 f \n");
    const offsets = [...xref.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((offset, index) => {
      expect(text.slice(offset, offset + 8)).toBe(`${String(index + 1)} 0 obj\n`);
    });
  });

  it("fits portrait and landscape scans inside the appropriate Letter envelope", async () => {
    const content = pdfText(
      await bytes(scanPdf([page(1000, 2000, 1), page(2000, 1000, 2)], "Letter")),
    );
    expect(content).toContain("/MediaBox [0 0 396.000 792.000]");
    expect(content).toContain("/MediaBox [0 0 792.000 396.000]");
    expect(content).toContain("/Filter /DCTDecode /Length 5");
  });

  it.each([
    ["folder\\pattern.pdf", "folder-pattern.pdf"],
    ["folder/pattern.PDF", "folder-pattern.pdf"],
    ["", "Scanned document.pdf"],
    ["pattern.pdf.pdf", "pattern.pdf.pdf"],
  ])("makes a safe filename from %s", (title, expected) => {
    expect(scanPdf([page(10, 10, 1)], title).name).toBe(expected);
  });
});
