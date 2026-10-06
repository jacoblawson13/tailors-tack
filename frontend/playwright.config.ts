import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke tests: happy paths only, against a running stack.
 *
 *   docker compose up --build -d          # from the repo root
 *   pnpm e2e                              # defaults to http://localhost:8080
 *
 * Point at another deployment with E2E_BASE_URL.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      // The product owner uses an iPad, so the smoke test runs at iPad size with touch.
      name: "ipad",
      use: {
        ...devices["iPad (gen 7)"],
        // WebKit is the real iPad engine, but Chromium is what CI and the course
        // environment install. Layout and behavior here do not depend on the engine.
        browserName: "chromium",
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
          : {},
      },
    },
  ],
});
