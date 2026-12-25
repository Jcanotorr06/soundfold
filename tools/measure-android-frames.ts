import { execFileSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";

// Measures how smoothly the app draws whatever is on screen: pnpm measure:android-frames [seconds].
// Give it at least 20 seconds, so that a few slow frames don't decide the result. Use a release build,
// because a development build is slower. https://developer.android.com/topic/performance/vitals/render

const APP = "io.github.jcanotorr06.soundfold";
const seconds = Number(process.argv[2] ?? 20);
if (!(seconds > 0)) throw new Error("Give the number of seconds to measure.");

const shell = (...args: ReadonlyArray<string>) =>
  execFileSync("adb", ["shell", ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

shell("dumpsys", "gfxinfo", APP, "reset");
const start = performance.now();
await setTimeout(seconds * 1000);
const report = shell("dumpsys", "gfxinfo", APP);
const took = (performance.now() - start) / 1000;

function read(label: string) {
  const value = new RegExp(`^${label}: (\\d+)`, "mu").exec(report)?.[1];
  if (value === undefined) throw new Error(`Android reported no "${label}". Is the app open?`);
  return Number(value);
}
const frames = read("Total frames rendered");
console.log(`${frames} frames in ${took.toFixed(1)} s, or ${(frames / took).toFixed(1)} a second`);
if (frames === 0) process.exit();
console.log(`${read("Number Frame deadline missed")} missed their deadline`);
for (const share of [50, 90, 95, 99]) {
  const [whole, gpu] = [read(`${share}th percentile`), read(`${share}th gpu percentile`)];
  console.log(`${share}% of frames took at most ${whole} ms, and ${gpu} ms on the graphics chip`);
}
