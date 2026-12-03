import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  workers: 1,
  use: {
    browserName: "chromium",
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL,
    viewport: { width: 1470, height: 827 },
    trace: "retain-on-failure",
  },
  // Deliberately no webServer: tests intercept requests and read the production build.
});
