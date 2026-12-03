// PDFs and PNGs are usually already compressed. Store their original bytes
// and write the standard UTF-8 ZIP records without another archive dependency.
const UTF8 = 1 << 11;
const MAX_OFFSET = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

async function crc32(file: Blob, signal: AbortSignal): Promise<number> {
  const reader = file.stream().getReader();
  let crc = 0xffffffff;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) return (crc ^ 0xffffffff) >>> 0;
      for (const byte of value) crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

function checkSize(size: number, count: number) {
  if (size >= MAX_OFFSET || count >= MAX_ENTRIES) {
    throw new Error("This project is too large to export as a ZIP.");
  }
}

export async function createZip(entries: ReadonlyMap<string, Blob>, signal: AbortSignal) {
  checkSize(0, entries.size);
  const encoder = new TextEncoder();
  const files: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;

  for (const [name, file] of entries) {
    const filename = encoder.encode(name);
    const local = new DataView(new ArrayBuffer(30));
    const central = new DataView(new ArrayBuffer(46));
    const nextOffset = offset + local.byteLength + filename.length + file.size;
    directorySize += central.byteLength + filename.length;
    checkSize(nextOffset + directorySize + 22, entries.size);
    const crc = await crc32(file, signal);

    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, UTF8, true);
    local.setUint16(12, 33, true); // ZIP date 1980-01-01, with no local timestamp.
    local.setUint32(14, crc, true);
    local.setUint32(18, file.size, true);
    local.setUint32(22, file.size, true);
    local.setUint16(26, filename.length, true);

    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, UTF8, true);
    central.setUint16(14, 33, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, file.size, true);
    central.setUint32(24, file.size, true);
    central.setUint16(28, filename.length, true);
    central.setUint32(42, offset, true);

    files.push(local.buffer, filename, file);
    directory.push(central.buffer, filename);
    offset = nextOffset;
  }

  signal.throwIfAborted();
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.size, true);
  end.setUint16(10, entries.size, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end.buffer], { type: "application/zip" });
}
