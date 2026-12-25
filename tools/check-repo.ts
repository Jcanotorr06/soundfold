import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";

import { parse } from "yaml";

// Checks the rules that no other tool can: exact versions, versions shared through the catalog, one
// public entry file, the shared TypeScript settings, and lint turned off without naming a rule.

interface Manifest {
  readonly exports?: unknown;
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly optionalDependencies?: Record<string, string>;
}

const EXACT = /^(npm:.+@)?\d+\.\d+\.\d+(-[\w.-]+)?$/u;
const ENTRY = "./src/index.ts";
const TSCONFIG = '{"extends":"../../tsconfig.base.json","include":["src"]}';
// Such a comment also hides the lint rule that would report it.
const DISABLES_ALL = /(?:ox|es)lint-disable(?:-next-line|-line)?[ \t]*(?:--|\*\/|$)/mu;

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
const folders = ["packages", "apps"].flatMap((parent) =>
  existsSync(parent) ? readdirSync(parent).map((name) => `${parent}/${name}`) : [],
);
const problems: Array<string> = [];
const pinnedIn = new Map<string, Array<string>>();

for (const folder of [".", "tools", ...folders]) {
  const file = path.posix.join(folder, "package.json");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pnpm has already rejected a manifest with another shape.
  const manifest = readJson(file) as Manifest;

  const versions = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies,
  };
  for (const [name, version] of Object.entries(versions)) {
    if (version === "catalog:" || version === "workspace:*") continue;
    if (!EXACT.test(version))
      problems.push(`${file}: pin ${name} to an exact version, not ${version}.`);
    pinnedIn.set(name, [...(pinnedIn.get(name) ?? []), file]);
  }

  if (!folder.startsWith("packages/")) continue;
  if (manifest.exports !== ENTRY) problems.push(`${file}: "exports" must be only "${ENTRY}".`);
  const config = `${folder}/tsconfig.json`;
  if (!existsSync(config) || JSON.stringify(readJson(config)) !== TSCONFIG) {
    problems.push(`${config} must be exactly ${TSCONFIG}.`);
  }
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pnpm has already rejected a workspace file with another shape.
const workspace = parse(readFileSync("pnpm-workspace.yaml", "utf8")) as {
  catalog: Record<string, string>;
};
for (const [name, version] of Object.entries(workspace.catalog)) {
  if (!EXACT.test(version))
    problems.push(`Catalog: pin ${name} to an exact version, not ${version}.`);
}
for (const [name, manifests] of pinnedIn) {
  if (manifests.length > 1 || name in workspace.catalog) {
    problems.push(
      `${manifests.join(", ")}: list ${name} once in pnpm's catalog and use "catalog:".`,
    );
  }
}

const code = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "*.ts",
    "*.tsx",
    "*.js",
    "*.mjs",
  ],
  { encoding: "utf8" },
);
for (const file of code.split("\0")) {
  if (file === "" || !existsSync(file) || !DISABLES_ALL.test(readFileSync(file, "utf8"))) continue;
  problems.push(`${file}: name the one lint rule to disable, and give the reason.`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
