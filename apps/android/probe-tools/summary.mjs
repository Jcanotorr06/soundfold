// PROTOTYPE. node summary.mjs <log> <mode> [from ms] [to ms]: what reached the server in that time.
import { readFileSync } from "node:fs";
const [, , file, mode, from = 0, to = Infinity] = process.argv;
const all = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse)
  .filter((r) => r.mode === mode && r.got >= from && r.got <= to);
const ticks = all.filter((r) => r.path === "/tick" && !r.failed);
const gaps = ticks
  .slice(1)
  .map((r, i) => r.got - ticks[i].got)
  .sort((a, b) => a - b);
const late = ticks.map((r) => r.got - Number(r.at)).sort((a, b) => a - b);
const at = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))];
const ns = ticks.map((r) => Number(r.n));
console.log(
  mode,
  JSON.stringify({
    ticks: ticks.length,
    missing: ns.length ? ns.at(-1) - ns[0] + 1 - new Set(ns).size : 0,
    seconds: ticks.length ? Math.round((ticks.at(-1).got - ticks[0].got) / 1000) : 0,
    gapMs: { median: at(gaps, 0.5), p95: at(gaps, 0.95), max: gaps.at(-1) },
    arrivalMs: { median: at(late, 0.5), max: late.at(-1) },
    retried: all.filter((r) => r.failed).length,
    timeLimits: all.filter((r) => r.path === "/hang-closed").length,
    hangs: all.filter((r) => r.path === "/hang").length,
  }),
);
