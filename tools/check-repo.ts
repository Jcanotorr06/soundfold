import { execFileSync, execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";

import { parse } from "yaml";

import { darkClasses } from "./lint-plugin/no-dark-variant.ts";
import { leftRightClasses } from "./lint-plugin/no-left-right.ts";
import { tokenStyles } from "./token-styles.ts";

// Checks the rules that no other tool can: exact versions, versions shared through the catalog, one
// public entry file, the shared TypeScript settings, lint turned off without naming a rule, and
// "left", "right", dark: classes and hardcoded colors in CSS files, components that the component
// sheet lacks, theme variables that don't match the design tokens, and native code that the owner
// hasn't approved.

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

// Everything with native code that Expo builds into the Android app. The owner approves each addition,
// even one that another package brings in.
const NATIVE_CODE = new Set([
  "@expo/dom-webview",
  "@expo/log-box",
  "expo",
  "expo-asset",
  "expo-background-task",
  "expo-constants",
  "expo-file-system",
  "expo-font",
  "expo-image-loader",
  "expo-image-manipulator",
  "expo-keep-awake",
  "expo-linking",
  "expo-modules-core",
  "expo-router",
  "expo-secure-store",
  "expo-sharing",
  "expo-sqlite",
  "expo-status-bar",
  "expo-task-manager",
  "react-native-audio-browser",
  "react-native-nitro-modules",
  "react-native-safe-area-context",
  "react-native-screens",
  "react-native-svg",
  "soundfold-downloads",
  "soundfold-playback",
  "unimodules-app-loader",
]);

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

for (const [file, text] of Object.entries(tokenStyles)) {
  if (!existsSync(file) || readFileSync(file, "utf8") !== text)
    problems.push(`${file} doesn't match packages/design/src/tokens.ts. Run pnpm tokens.`);
}

function autolinking(command: string): unknown {
  return JSON.parse(
    execSync(`pnpm exec expo-modules-autolinking ${command} --platform android --json`, {
      cwd: "apps/android",
      encoding: "utf8",
    }),
  );
}
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The output of a pinned tool, and the list below fails if its shape changes.
const expoModules = autolinking("resolve") as { modules: Array<{ packageName: string }> };
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- As above.
const otherModules = autolinking("react-native-config") as { dependencies: object };
const linked = new Set([
  ...expoModules.modules.map(({ packageName }) => packageName),
  ...Object.keys(otherModules.dependencies),
]);
for (const name of linked.difference(NATIVE_CODE)) {
  problems.push(
    `apps/android: ${name} adds native code. Ask the owner, then list it in tools/check-repo.ts.`,
  );
}
for (const name of NATIVE_CODE.difference(linked))
  problems.push(`tools/check-repo.ts: remove ${name}, which is no longer in apps/android.`);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
