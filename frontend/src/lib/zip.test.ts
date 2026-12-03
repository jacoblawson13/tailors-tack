// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createZip } from "./zip";

describe("project ZIP", () => {
  it("writes UTF-8 entry names and keeps original bytes with the correct CRC", async () => {
    const name = "PDFs/Été.pdf";
    const bytes = new Uint8Array([0, 255, 240, 100, 200]);
    const zip = await createZip(new Map([[name, new Blob([bytes])]]), new AbortController().signal);
    const contents = await zip.arrayBuffer();
    const data = new DataView(contents);
    const filenameLength = data.getUint16(26, true);
    const directory = 30 + filenameLength + bytes.length;
    const end = contents.byteLength - 22;

    expect(zip.type).toBe("application/zip");
    expect(data.getUint32(0, true)).toBe(0x04034b50);
    expect(data.getUint16(6, true) & (1 << 11)).toBe(1 << 11);
    expect(new TextDecoder().decode(contents.slice(30, 30 + filenameLength))).toBe(name);
    expect(new Uint8Array(contents.slice(30 + filenameLength, directory))).toEqual(bytes);
    expect(data.getUint32(14, true)).toBe(0x39cd661d);
    expect(data.getUint32(directory, true)).toBe(0x02014b50);
    expect(data.getUint16(end + 10, true)).toBe(1);
    expect(data.getUint32(end + 16, true)).toBe(directory);
  });

  it("rejects a cancelled export", async () => {
    await expect(createZip(new Map(), AbortSignal.abort())).rejects.toHaveProperty(
      "name",
      "AbortError",
    );
  });
});
