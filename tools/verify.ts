import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";

import { parse } from "yaml";

import { requireJava } from "./android-sdk.ts";

// Runs the steps of .github/workflows/pr.yml at the same time, and shows the output of those that
// fail. The steps are read from that file, so a new one runs here too.

const BASE = "origin/develop";
// It starts the servers that other steps test against.
const FIRST = "Start test Sources";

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

const first = steps.filter(({ name }) => name === FIRST);
const others = steps.filter(({ name }) => name !== FIRST);
const unknown = steps.find((step) => step.run.includes("${{"));
if (first.length !== 1 || unknown) {
  console.error(`tools/verify.ts can't run ${unknown?.name ?? FIRST} as pr.yml has it now.`);
  process.exit(1);
}

const kotlinChanges = execFileSync("sh", ["tools/android-kotlin-changes.sh", BASE], {
  encoding: "utf8",
}).trim();
if (kotlinChanges) requireJava();

const passed = [...(await Promise.all(first.map(run))), ...(await Promise.all(others.map(run)))];
if (passed.includes(false)) process.exitCode = 1;
