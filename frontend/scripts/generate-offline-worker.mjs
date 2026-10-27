/**
 * Generate a versioned, read-only application-shell service worker from the Vite build.
 * There is deliberately no caching of /api/ requests, cookies, or uploaded PDFs here:
 * private offline pattern data belongs in IndexedDB, not Cache Storage.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const templateFile = fileURLToPath(new URL("./offline-worker.template.txt", import.meta.url));

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(directory, entry.name);
      return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
    }),
  );
  return paths.flat();
}

const files = (await listFiles(dist))
  .map((file) => path.relative(dist, file).split(path.sep).join("/"))
  .filter((name) => name !== "sw.js" && !name.startsWith("pdfjs/wasm/"))
  .sort();

if (!files.includes("index.html")) {
  throw new Error("Cannot create an offline shell without dist/index.html.");
}

// Hash asset names and contents; a deploy changes the worker even if a public
// asset changed without changing its filename (icons, PDF.js support files).
const hash = createHash("sha256");
for (const name of files) {
  hash.update(name);
  hash.update(await readFile(path.join(dist, name)));
}
const revision = hash.digest("hex").slice(0, 16);

const urls = files.map((name) => `/${name.split("/").map(encodeURIComponent).join("/")}`);
const template = await readFile(templateFile, "utf8");
const output = template
  .replace("__VERSION__", revision)
  .replace("__PRECACHE__", JSON.stringify(urls));
await writeFile(path.join(dist, "sw.js"), output, "utf8");
console.log(`Offline shell: ${String(urls.length)} static assets for build ${revision}.`);
