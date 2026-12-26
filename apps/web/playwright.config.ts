import { once } from "node:events";
import { createServer } from "node:net";

import { defineConfig, devices } from "@playwright/test";

async function freePort(): Promise<string> {
  const server = createServer().listen(0);
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (address === null || typeof address === "string") throw new Error("No free port.");
  return String(address.port);
}

// A fixed port would let a server from another worktree answer, and the journeys would test its
// build. Kept in the environment, because every worker reads this file again.
process.env.JOURNEYS_PORT ??= await freePort();
const PORT = process.env.JOURNEYS_PORT;
const BASE_URL = `http://localhost:${PORT}`;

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
  webServer: {
    command: `vp preview --port ${PORT} --strictPort`,
    // The measurements start it from their own folder.
    cwd: import.meta.dirname,
    url: BASE_URL,
  },
});
