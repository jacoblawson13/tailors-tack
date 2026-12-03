/// <reference types="vitest/config" />
import { createReadStream } from "node:fs";
import { cp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * PDF.js fetches font, character-map and image-decoder files at runtime, from
 * /pdfjs/ (see src/lib/pdf.ts). Serve them straight from the package in development
 * and copy them into dist/ for production, so nginx serves them like any other file.
 */
function pdfjsAssets(): Plugin {
  const packageDir = path.dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));
  const folders = ["cmaps", "standard_fonts", "wasm", "iccs"];
  let outDir = "dist";
  return {
    name: "pdfjs-assets",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const relative = decodeURIComponent((req.url ?? "").split("?")[0] ?? "");
        const file = path.resolve(packageDir, `.${relative}`);
        const allowed = folders.some((f) => file.startsWith(path.join(packageDir, f) + path.sep));
        if (!allowed) {
          next();
          return;
        }
        res.setHeader(
          "Content-Type",
          file.endsWith(".js") ? "text/javascript" : "application/octet-stream",
        );
        createReadStream(file)
          .on("error", () => {
            next();
          })
          .pipe(res);
      });
    },
    async writeBundle() {
      await Promise.all(
        folders.map((f) =>
          cp(path.join(packageDir, f), path.join(outDir, "pdfjs", f), { recursive: true }),
        ),
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  server: {
    // In development, forward API calls to uvicorn so the browser sees one origin,
    // exactly as it will behind nginx in production.
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test_setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/api/schema.d.ts", "src/test/**", "src/**/*.test.{ts,tsx}"],
      reporter: ["text", "html"],
      // Keep the constitution's 80% minimum, with stricter frontend regression gates.
      // Scanner, dialogs, and materials editing are now exercised by behavior tests.
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
