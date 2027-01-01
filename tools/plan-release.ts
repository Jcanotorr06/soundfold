import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";

import { planRelease } from "./release-plan.ts";

// Tells .github/workflows/release.yml what to build. With nothing to release, it writes no outputs.

const { GITHUB_OUTPUT, GITHUB_REF = "", GITHUB_RUN_NUMBER } = process.env;
if (GITHUB_OUTPUT === undefined) throw new Error("Only the release workflow runs this.");

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pnpm has already rejected a manifest with another shape.
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const plan = planRelease({
  branch: GITHUB_REF.replace("refs/heads/", ""),
  version,
  tags: execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" }).trim().split("\n"),
  changelog: readFileSync("CHANGELOG.md", "utf8"),
  run: Number(GITHUB_RUN_NUMBER),
});

if (plan === undefined) {
  console.log("Nothing to release.");
} else {
  console.log(plan);
  // Notes have several lines, so they need an end mark that they can't contain.
  const end = randomUUID();
  for (const [name, value] of Object.entries(plan))
    appendFileSync(GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
}
