import { defineConfig, devices } from "@playwright/test";

import journeys from "../playwright.config.ts";

// Edge must be installed. The others come with Playwright.
export default defineConfig({
  ...journeys,
  testDir: ".",
  outputDir: "../test-results/measurements",
  fullyParallel: true,
  // More at once could make the sound stall.
  workers: 6,
  timeout: 60_000,
  reporter: "./print-results.ts",
  projects: [
    { name: "Chromium", use: devices["Desktop Chrome"] },
    { name: "Edge", use: { ...devices["Desktop Edge"], channel: "msedge" } },
    { name: "Firefox", use: devices["Desktop Firefox"] },
  ],
});
