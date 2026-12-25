import { spawnSync } from "node:child_process";

// Bundles the app as a check. Uniwind only prints an error for a style that it can't read, and Expo
// still reports success. --clear, because a style read from Metro's cache prints nothing.
const { status, stdout, stderr } = spawnSync("expo export --platform android --clear", {
  shell: true,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
process.stdout.write(stdout);
process.stderr.write(stderr);
const unreadStyle = `${stdout}${stderr}`.includes("Uniwind Error");
if (unreadStyle) console.error("Uniwind couldn't read a style. Its error is above.");
process.exitCode = unreadStyle ? 1 : (status ?? 1);
