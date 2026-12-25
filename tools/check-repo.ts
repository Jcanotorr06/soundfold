import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";

import { parse } from "yaml";

import { darkClasses } from "./lint-plugin/no-dark-variant.ts";
import { leftRightClasses } from "./lint-plugin/no-left-right.ts";

// Checks the rules that no other tool can: exact versions, versions shared through the catalog, one
// public entry file, the shared TypeScript settings, lint turned off without naming a rule, and
// "left", "right", dark: classes and hardcoded colors in CSS files, and components that
// the component sheet lacks.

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

// CSS properties and values that have a twin with "start" and "end".
const LEFT_RIGHT =
  /(?:^|[\s;{])(?:(?:(?:scroll-)?(?:margin|padding)|border)-)?(?:left|right)(?:-(?:color|style|width))?\s*:|(?:text-align|float|clear)\s*:\s*(?:left|right)\b|border-(?:top|bottom)-(?:left|right)-radius/u;

// A color given to anything but a theme variable.
const CSS_COLOR =
  /(?:^|[\s;{])(?!--)[a-z-]+\s*:[^;{}]*(?:#[\da-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\()[^;{}]*[;}]/iu;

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

function textOf(...patterns: ReadonlyArray<string>): Array<[file: string, text: string]> {
  const list = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...patterns];
  return execFileSync("git", list, { encoding: "utf8" })
    .split("\0")
    .filter((file) => file !== "" && existsSync(file))
    .map((file) => [file, readFileSync(file, "utf8")]);
}
for (const [file, text] of textOf("*.ts", "*.tsx", "*.js", "*.mjs")) {
  if (DISABLES_ALL.test(text))
    problems.push(`${file}: name the one lint rule to disable, and give the reason.`);
}
for (const [file, text] of textOf("*.css")) {
  if (LEFT_RIGHT.test(text) || leftRightClasses(text).length > 0)
    problems.push(`${file}: write "left" and "right" as start and end, as in margin-inline-start.`);
  if (file.startsWith("apps/web/") && darkClasses(text).length > 0)
    problems.push(`${file}: replace dark: classes with a theme variable.`);
  if (CSS_COLOR.test(text)) problems.push(`${file}: use a theme color, as in var(--primary).`);
}

const COMPONENTS = "apps/web/src/components/ui/";
const SHEET = "apps/web/src/component-sheet.tsx";
const sheet = readFileSync(SHEET, "utf8");
for (const [file] of textOf(`${COMPONENTS}*.tsx`)) {
  if (!sheet.includes(`#components/ui/${path.posix.basename(file)}`))
    problems.push(`${file}: show it in ${SHEET}, which the journeys check.`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
