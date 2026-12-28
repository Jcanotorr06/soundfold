import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";

import { parse } from "yaml";

import { requireJava } from "./android-sdk.ts";

// Runs the steps of .github/workflows/pr.yml, most of them at the same time, and shows the output of
// those that fail. The steps are read from that file, so a new one runs here too.

const BASE = "origin/develop";
// It starts the servers that other steps test against.
const FIRST = "Start test Sources";
// They depend on real time, so they fail on a busy computer. Each runs by itself, after the others.
const ALONE = ["Tests", "Web journeys"];

interface Step {
  readonly name: string;
  readonly run: string;
}

function run({ name, run: script }: Step): Promise<boolean> {
  const start = performance.now();
  return new Promise((resolve) => {
    // As on GitHub, -e stops at a failure.
    const child = spawn("sh", ["-e", "-c", script], {
      env: { ...process.env, BASE, CI: "true", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (error) => {
      output += error.message;
      resolve(false);
    });
    child.on("close", (code) => {
      const seconds = Math.round((performance.now() - start) / 1000);
      console.log(`${code === 0 ? "pass" : "FAIL"}  ${name} (${seconds} s)`);
      if (code !== 0) console.log(output.replace(/^/gmu, "      "));
      resolve(code === 0);
    });
  });
}

// Git for Windows has sh and the tools that the steps use, but only its own terminal finds them.
if (process.platform === "win32") {
  const git = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
  process.env.PATH += `${path.delimiter}${path.join(git, "../../../usr/bin")}`;
}

// The steps that run only what a PR affects compare commits, so they would skip these and pass.
if (execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }) !== "") {
  console.error("Commit your changes first. Some checks only see what is committed.");
  process.exit(1);
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- GitHub rejects a workflow with another shape.
const workflow = parse(readFileSync(".github/workflows/pr.yml", "utf8")) as {
  readonly jobs: { readonly check: { readonly steps: ReadonlyArray<Partial<Step>> } };
};
// Only the steps that prepare GitHub's machine have no name.
const steps = workflow.jobs.check.steps.flatMap(({ name, run: script }) =>
  name === undefined || script === undefined
    ? []
    : [{ name, run: script.replaceAll("${{ github.event.pull_request.head.sha }}", "HEAD") }],
);

const apart = [FIRST, ...ALONE];
const named = (name: string) => steps.filter((step) => step.name === name);
// A renamed step would otherwise run beside the others again.
const unusable =
  apart.find((name) => named(name).length !== 1) ??
  steps.find((step) => step.run.includes("${{"))?.name;
if (unusable !== undefined) {
  console.error(`tools/verify.ts can't run ${unusable} as pr.yml has it now.`);
  process.exit(1);
}
const together = steps.filter(({ name }) => !apart.includes(name));

const kotlinChanges = execFileSync("sh", ["tools/android-kotlin-changes.sh", BASE], {
  encoding: "utf8",
}).trim();
if (kotlinChanges) requireJava();

for (const group of [named(FIRST), together, ...ALONE.map(named)]) {
  // oxlint-disable-next-line eslint/no-await-in-loop -- A group waits until the computer is free again.
  const passed = await Promise.all(group.map(run));
  if (passed.includes(false)) process.exitCode = 1;
}
