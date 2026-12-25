import { defineConfig, devices } from "@playwright/test";

const BASE_URL = "http://localhost:4173";

// The journeys use the finished build, as a listener would.
export default defineConfig({
  testDir: "journeys",
  outputDir: "test-results",
  use: {
    baseURL: BASE_URL,
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: { command: "vp preview --port 4173 --strictPort", url: BASE_URL },
});
