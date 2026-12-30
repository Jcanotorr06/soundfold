import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { strict as effectRules } from "@effect/tsgo/oxlint-presets";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import config from "../vite.config.ts";

// An update to a tool can silently turn a rule off. This breaks every rule in a copy of the repo and
// checks that the real commands notice.

const REPO = path.resolve(import.meta.dirname, "..");

// file: [code, the rules that must report it]
const LINT: Record<string, readonly [code: string, ...rules: ReadonlyArray<string>]> = {
  // TypeScript
  "packages/design/src/unchecked-index.ts": [
    `export const first = (names: ReadonlyArray<string>): string => names[0];`,
    "typescript(TS2322)",
  ],
  "packages/design/src/optional-undefined.ts": [
    `export const place: { position?: number } = { position: undefined };`,
    "typescript(TS2375)",
  ],
  "packages/design/src/implicit-any.ts": [
    `export const same = (value) => value;`,
    "typescript(TS7006)",
  ],
  "packages/design/src/missing-return.ts": [
    `export function icon(on: boolean) { if (on) return 1; }`,
    "typescript(TS7030)",
  ],
  "packages/design/src/enum.ts": [`export enum Medium { Music }`, "typescript(TS1294)"],
  "packages/design/src/any.ts": [`export const value: any = 1;`, "typescript(no-explicit-any)"],
  "packages/design/src/any-from-library.ts": [
    `export const value: string = JSON.parse("1");`,
    "typescript(no-unsafe-assignment)",
  ],
  "packages/design/src/non-null.ts": [
    `export const size = (name?: string) => name!.length;`,
    "typescript(no-non-null-assertion)",
  ],
  "packages/design/src/cast.ts": [
    `export const name = (value: unknown) => value as string;`,
    "typescript(no-unsafe-type-assertion)",
  ],
  "packages/design/src/switch.ts": [
    `export function icon(medium: "music" | "podcast") { switch (medium) { case "music": return 1; default: return 2; } }`,
    "typescript(switch-exhaustiveness-check)",
  ],
  "packages/design/src/promise.ts": [
    `declare const save: () => Promise<void>; export const run = () => { save(); };`,
    "typescript(no-floating-promises)",
  ],

  "packages/design/src/any-call.ts": [
    `const value = JSON.parse("{}");\nexport const run = () => { value(); value.go(); };`,
    "typescript(no-unsafe-call)",
    "typescript(no-unsafe-member-access)",
  ],
  "packages/design/src/any-return.ts": [
    `export const parse = (text: string): string => JSON.parse(text);`,
    "typescript(no-unsafe-return)",
  ],
  "packages/design/src/any-argument.ts": [
    `declare const show: (text: string) => void;\nexport const run = () => { show(JSON.parse("1")); };`,
    "typescript(no-unsafe-argument)",
  ],
  "packages/text/src/reference.ts": [
    `/// <reference types="node" />\nexport const value = 1;`,
    "typescript(triple-slash-reference)",
  ],

  // Exceptions to a rule
  "packages/design/src/no-reason.ts": [
    `// oxlint-disable-next-line typescript/no-explicit-any\nexport const value: any = 1;`,
    "soundfold(require-disable-reason)",
  ],
  "packages/design/src/whole-file.ts": [
    `/* oxlint-disable typescript/no-explicit-any -- reason */\nexport const value: any = 1;`,
    "soundfold(require-disable-reason)",
  ],
  "packages/design/src/effect-directive.ts": [
    `// @effect-diagnostics floatingEffect:off\nexport const value = 1;`,
    "soundfold(require-disable-reason)",
  ],
  "packages/design/src/ts-expect-error.ts": [
    `// @ts-expect-error\nexport const value: string = 1;`,
    "typescript(ban-ts-comment)",
  ],
  "packages/design/src/unused-disable.ts": [
    `// oxlint-disable-next-line typescript/no-explicit-any -- reason\nexport const value = 1;`,
    "Unused oxlint-disable directive (no problems were reported).",
  ],

  // Files and names
  "packages/design/src/CoverColor.ts": [`export const value = 1;`, "unicorn(filename-case)"],
  "packages/design/src/default-export.ts": [`export default 1;`, "import(no-default-export)"],
  "packages/design/src/reexport.ts": [
    `export { value } from "./any.ts";`,
    "soundfold(no-reexport-file)",
  ],

  // Package boundaries
  "apps/android/src/shell/imports-playback-library.ts": [
    `import "react-native-audio-browser";`,
    "soundfold(package-boundaries)",
  ],
  "packages/design/src/undeclared.ts": [
    `export { value } from "@soundfold/core";`,
    "typescript(TS2307)",
    "soundfold(package-boundaries)",
  ],
  "packages/core/src/imports-sources.ts": [
    `import "@soundfold/sources";\nexport const value = 1;`,
    "soundfold(package-boundaries)",
  ],
  "packages/sources/src/imports-text.ts": [
    `import "@soundfold/text";\nexport const value = 1;`,
    "soundfold(package-boundaries)",
  ],
  "packages/sources/src/past-entry.ts": [
    `import "@soundfold/core/src/index.ts";\nexport const value = 1;`,
    "soundfold(package-boundaries)",
  ],
  "packages/sources/src/by-path.ts": [
    `import "../../core/src/index.ts";\nexport const value = 1;`,
    "soundfold(package-boundaries)",
  ],
  "packages/text/src/core-value.ts": [
    `import { value } from "@soundfold/core";\nexport const copy = value;`,
    "soundfold(package-boundaries)",
  ],
  "packages/design/src/cycle-a.ts": [
    `import { b } from "./cycle-b.ts";\nexport const a = (): number => b();`,
    "import(no-cycle)",
  ],
  "packages/design/src/cycle-b.ts": [
    `import { a } from "./cycle-a.ts";\nexport const b = (): number => a();`,
    "import(no-cycle)",
  ],
  "packages/design/src/browser.ts": [
    `export const title = () => document.title;`,
    "typescript(TS2584)",
  ],
  "packages/design/src/node-global.ts": [
    `export const path = () => process.env;`,
    "typescript(TS2591)",
  ],
  "packages/design/src/node-module.ts": [
    `import "node:fs";\nexport const value = 1;`,
    "typescript(TS2882)",
  ],
  "packages/design/src/react-native.ts": [
    `import "react-native";\nexport const value = 1;`,
    "eslint(no-restricted-imports)",
  ],
  "packages/design/src/react.ts": [
    `import "react";\nexport const value = 1;`,
    "eslint(no-restricted-imports)",
  ],
  "packages/design/src/zustand.ts": [
    `import "zustand";\nexport const value = 1;`,
    "eslint(no-restricted-imports)",
  ],
  "packages/design/src/hermes.ts": [
    `export const sort = (names: ReadonlyArray<string>) => names.toSorted();`,
    "soundfold(no-hermes-unsupported-apis)",
  ],
  "packages/design/src/memo.ts": [
    `declare const useMemo: (make: () => number) => number;\nexport const useValue = () => useMemo(() => 1);`,
    "soundfold(no-manual-memo)",
  ],

  "packages/design/src/installed-at-root.ts": [
    `import "knip";\nexport const value = 1;`,
    "soundfold(package-boundaries)",
  ],
  "packages/design/src/type-cycle-a.ts": [
    `import type { B } from "./type-cycle-b.ts";\nexport interface A { readonly b?: B }`,
    "import(no-cycle)",
  ],
  "packages/design/src/type-cycle-b.ts": [
    `import type { A } from "./type-cycle-a.ts";\nexport interface B { readonly a?: A }`,
    "import(no-cycle)",
  ],

  // The web app
  "apps/web/src/no-alt.tsx": [
    `export const Cover = () => <img src="/cover.jpg" />;`,
    "jsx-a11y(alt-text)",
  ],
  "apps/web/src/untranslated.tsx": [
    `export const Empty = () => <p>Nothing is playing</p>;`,
    "lingui(no-unlocalized-strings)",
  ],
  "apps/web/src/lowercase.tsx": [
    `export const Count = ({ n }: { n: number }) => <p aria-label="count">{n} tracks</p>;`,
    "react(jsx-no-literals)",
    "react(jsx-no-literals)",
  ],
  "packages/text/src/untranslated.ts": [
    `export const unreachable = () => "The server can't be reached";`,
    "lingui(no-unlocalized-strings)",
  ],
  "apps/web/src/left.tsx": [
    `export const Row = () => <p className="md:pl-4 data-[side=left]:text-left! [margin-left:var(--gap)] object-left" />;`,
    ...Array.from({ length: 3 }, () => "soundfold(no-left-right)"),
  ],
  "apps/web/src/palette-color.tsx": [
    `export const Row = () => <p className="bg-red-500" />;`,
    "shadcn(no-raw-colors)",
  ],
  "apps/web/src/color-value.tsx": [
    `export const Row = () => <p className="bg-[#333] shadow-[0_0_4px_#f00]" />;`,
    "shadcn(no-arbitrary-values)",
    "shadcn(no-arbitrary-values)",
  ],
  "apps/web/src/inline-color.tsx": [
    `export const Row = () => <p style={{ color: "#333" }} />;`,
    "shadcn(no-inline-styles)",
  ],
  "apps/web/src/restyled.tsx": [
    `import { Button } from "./components/ui/button.tsx";\nexport const Play = () => <Button className="p-4" />;`,
    "shadcn(no-restyle)",
  ],
  "apps/web/src/restyled-by-alias.tsx": [
    `import { Button } from "#components/ui/button.tsx";\nexport const Play = () => <Button className="p-4" />;`,
    "shadcn(no-restyle)",
  ],
  "apps/web/src/dark.tsx": [
    `export const Row = () => <p className="dark:bg-muted md:not-dark:hover:bg-card group-data-[side=dark]:p-4" />;`,
    ...Array.from({ length: 2 }, () => "soundfold(no-dark-variant)"),
  ],
  "apps/web/src/link-in-button.tsx": [
    `import { Link } from "@tanstack/react-router";\nimport { Button } from "#components/ui/button.tsx";\nexport const Home = () => <Button render={<Link to="/" />} />;\nexport const Site = () => <Button render={(props) => { return <a {...props} href="/" />; }} />;`,
    ...Array.from({ length: 2 }, () => "soundfold(no-link-in-button)"),
  ],
  "apps/web/src/native.ts": [
    [
      "expo",
      "expo-router",
      "react-native",
      "react-native-web",
      "@react-native-community/x",
      "uniwind",
    ]
      .map((name) => `import "${name}";`)
      .join("\n"),
    ...Array.from({ length: 6 }, () => "eslint(no-restricted-imports)"),
  ],
  "apps/web/src/another-app.ts": [
    `import "@soundfold/android";`,
    // Undeclared, and not allowed.
    "soundfold(package-boundaries)",
    "soundfold(package-boundaries)",
  ],
  "apps/web/src/hook-order.tsx": [
    `import { useState } from "react";\nexport function Row({ on }: { on: boolean }) { if (!on) return null; const [name] = useState(""); return <p>{name}</p>; }`,
    "react(hooks)",
  ],
  "apps/web/src/hook-dependencies.tsx": [
    `import { useEffect } from "react";\nexport function Title({ name }: { name: string }) { useEffect(() => { document.title = name; }, []); return null; }`,
    "react-hooks(exhaustive-deps)",
  ],
  "apps/web/src/impure.tsx": [
    `export function Row() { return <p>{Math.random()}</p>; }`,
    "react(purity)",
  ],
  "apps/web/src/ref.tsx": [
    `import { useRef } from "react";\nexport function Row() { const seen = useRef(0); return <p>{seen.current}</p>; }`,
    "react(refs)",
  ],
  "apps/web/src/effect-state.tsx": [
    `import { useEffect, useState } from "react";\nexport function Row({ name }: { name: string }) { const [copy, setCopy] = useState(""); useEffect(() => { setCopy(name); }, [name]); return <p>{copy}</p>; }`,
    "react(set-state-in-effect)",
  ],

  // The Android app
  "apps/android/src/no-role.tsx": [
    `import { Pressable } from "react-native";\nexport const Play = () => <Pressable onPress={() => {}} />;`,
    "react-native-a11y(has-valid-accessibility-descriptors)",
  ],
  "apps/android/src/action.tsx": [
    `import { View } from "react-native";\nexport const Row = () => <View accessibilityActions={[{ name: "activate" }]} />;`,
    "react-native-a11y(has-valid-accessibility-actions)",
  ],
  "apps/android/src/nested.tsx": [
    `import { Pressable } from "react-native";\nexport const Row = () => <Pressable accessible accessibilityRole="button"><Pressable accessibilityRole="button" /></Pressable>;`,
    "react-native-a11y(no-nested-touchables)",
  ],
  "apps/android/src/untranslated.tsx": [
    `import { Text } from "react-native";\nexport const Empty = () => <Text>Nothing is playing</Text>;`,
    "lingui(no-unlocalized-strings)",
  ],
  "apps/android/src/lowercase.tsx": [
    `import { Text } from "react-native";\nexport const Count = ({ n }: { n: number }) => <Text accessibilityLabel="count">{n} tracks</Text>;`,
    "react(jsx-no-literals)",
    "react(jsx-no-literals)",
  ],
  "apps/android/src/left.tsx": [
    `import { View } from "react-native";\nexport const Row = () => <View className="pl-4 pt-safe" style={{ left: 0, marginLeft: 4, borderTopRightRadius: 4 }} />;\nexport const Inset = () => <View className="pl-safe-offset-4 right-safe" />;`,
    ...Array.from({ length: 5 }, () => "soundfold(no-left-right)"),
  ],
  "apps/android/src/left-sheet.ts": [
    `import { StyleSheet } from "react-native";\nexport const styles = StyleSheet.create({ row: { right: 0, textAlign: "left" } });`,
    ...Array.from({ length: 2 }, () => "soundfold(no-left-right)"),
  ],
  "apps/android/src/unknown-color.tsx": [
    `import { Text } from "react-native";\nconst color = "active:bg-red-500/50!";\nexport const Row = () => <Text testID="text-to-speech" className={\`text-body text-secondary-foreground border-bs-secondary border-continuous \${color}\`} />;`,
    ...Array.from({ length: 2 }, () => "soundfold(no-unknown-android-color)"),
  ],
  "apps/android/src/hermes.ts": [
    `export const sort = (names: ReadonlyArray<string>) => names.toSorted();\nexport const parts = () => new Intl.Segmenter("en");\nexport const hash = async (bytes: BufferSource) => crypto.subtle.digest("SHA-256", bytes);`,
    ...Array.from({ length: 3 }, () => "soundfold(no-hermes-unsupported-apis)"),
  ],
  "apps/android/src/style-word.tsx": [
    `import { View } from "react-native";\nexport const Row = () => <View style="wide" />;`,
    "react(style-prop-object)",
  ],
  "apps/android/src/optional-undefined.ts": [
    `export const place: { position?: number } = { position: undefined };`,
    "typescript(TS2375)",
  ],
  "apps/android/src/another-app.ts": [
    `import "@soundfold/web";`,
    // Undeclared, and not allowed.
    "soundfold(package-boundaries)",
    "soundfold(package-boundaries)",
  ],
  "apps/android/src/hook-dependencies.tsx": [
    `import { useEffect } from "react";\nexport function Row({ show, name }: { show: (name: string) => void; name: string }) { useEffect(() => { show(name); }, [show]); return null; }`,
    "react-hooks(exhaustive-deps)",
  ],

  "tools/side-effect.ts": [`import "yaml";`, "import(no-unassigned-import)"],

  // Effect
  "packages/core/src/never-run.ts": [
    `import * as Effect from "effect/Effect";\nexport function save() { Effect.log("saved"); }`,
    "effecttsgo(floating-effect)",
  ],
  "packages/core/src/started.ts": [
    `import * as Effect from "effect/Effect";\nexport const start = () => Effect.runFork(Effect.void);`,
    "eslint(no-restricted-properties)",
  ],
  "packages/core/src/all-of-effect.ts": [
    `import { Effect } from "effect";\nexport const value = Effect.void;`,
    "eslint(no-restricted-imports)",
  ],
  "packages/core/src/named-import.ts": [
    `import { succeed } from "effect/Effect";\nexport const value = succeed(1);`,
    "effecttsgo(prefer-namespace-import)",
  ],
  "packages/core/src/untyped-failure.ts": [
    `import * as Effect from "effect/Effect";\nexport const value = Effect.fail(new Error("no"));`,
    "effecttsgo(global-error-in-effect-failure)",
  ],
  "packages/core/src/unstable.ts": [
    `import * as HttpClient from "effect/http/HttpClient";\nexport const value = HttpClient.get("/");`,
    "effecttsgo(unstable-api-usage)",
  ],
  "packages/core/src/async.ts": [
    `export const load = async () => 1;`,
    "effecttsgo(async-function)",
  ],
  "packages/core/src/new-promise.ts": [
    `export const value = () => new Promise<void>((resolve) => { resolve(); });`,
    "effecttsgo(new-promise)",
  ],
  "packages/core/src/throw.ts": [
    `export function stop(): never { throw new Error("no"); }`,
    "soundfold(no-exceptions)",
  ],
  "packages/sources/src/try.ts": [
    `export function parse(text: string): unknown { try { return JSON.parse(text); } catch { return null; } }`,
    "soundfold(no-exceptions)",
  ],
  "packages/core/src/date.ts": [`export const now = () => Date.now();`, "effecttsgo(global-date)"],
  "packages/core/src/date-in-effect.ts": [
    `import * as Effect from "effect/Effect";\nexport const now = Effect.gen(function* () { yield* Effect.void; return Date.now(); });`,
    "effecttsgo(global-date-in-effect)",
  ],
  "packages/core/src/timer.ts": [
    `export const later = () => setTimeout(() => {}, 1);`,
    "typescript(TS2304)",
  ],

  "packages/core/src/fetch.ts": [`export const load = () => fetch("/");`, "typescript(TS2304)"],
  "packages/core/src/clock-passed-on.ts": [
    `export const now = (read = Date.now) => read();`,
    "eslint(no-restricted-properties)",
  ],
  "packages/core/src/runtime.ts": [
    `import * as ManagedRuntime from "effect/ManagedRuntime";\nexport const make = ManagedRuntime.make;`,
    "eslint(no-restricted-imports)",
  ],
  "packages/core/src/unknown-failure.ts": [
    `import * as Effect from "effect/Effect";\nexport const run = (task: Effect.Effect<void, unknown>) => Effect.asVoid(task);`,
    "effecttsgo(any-unknown-in-error-context)",
  ],

  // Tests
  "packages/core/src/waits.test.ts": [
    `import { it } from "@effect/vitest";\nimport * as Effect from "effect/Effect";\nit.live("waits", () => Effect.sleep("1 second"));`,
    "soundfold(no-fixed-wait-or-retry)",
  ],
  "packages/core/src/waits-with-live.test.ts": [
    `import { it } from "@effect/vitest";\nimport * as Effect from "effect/Effect";\nimport * as TestClock from "effect/testing/TestClock";\nit.effect("waits", () => TestClock.withLive(Effect.sleep("1 second")));`,
    "soundfold(no-fixed-wait-or-retry)",
  ],
  "packages/core/src/unstable.test.ts": [
    `import "effect/http/HttpClient";`,
    "eslint(no-restricted-imports)",
  ],
  "packages/core/vite.config.ts": [
    `import { defineConfig } from "vite-plus";\nexport default defineConfig({ test: { retry: 2 } });`,
    "soundfold(no-fixed-wait-or-retry)",
  ],
  "packages/core/src/retries.test.ts": [
    `import { it } from "@effect/vitest";\nimport * as Effect from "effect/Effect";\nit.effect("retries", () => Effect.void, { retry: 3 });`,
    "soundfold(no-fixed-wait-or-retry)",
  ],
};

interface Result {
  readonly code: number;
  readonly output: string;
}

let copy = "";
const results: Record<string, Result> = {};

function run(command: string, input = ""): Promise<Result> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      { cwd: copy, shell: true, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ code: error === null ? 0 : 1, output: stdout + stderr });
      },
    );
    // A quick command can be gone before this writes. What it printed still says how it went.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

async function write(file: string, text: string) {
  await mkdir(path.dirname(path.join(copy, file)), { recursive: true });
  await writeFile(path.join(copy, file), text);
}

async function change(file: string, from: string, to: string) {
  const text = await readFile(path.join(copy, file), "utf8");
  expect(text).toContain(from);
  await write(file, text.replace(from, to));
}

beforeAll(async () => {
  copy = await mkdtemp(path.join(tmpdir(), "soundfold-"));
  const skip = new Set([".expo", ".git", "dist", "node_modules", "test-results"]);
  // Expo makes this one, and a build leaves gigabytes in it.
  const native = path.join(REPO, "apps/android/android");
  await cp(REPO, copy, {
    recursive: true,
    filter: (source) => !skip.has(path.basename(source)) && source !== native,
  });
  await run("git init --quiet");
  const install = await run("pnpm install --frozen-lockfile --prefer-offline --ignore-scripts");
  expect(install.output).not.toContain("ERR_");
  results.clean = await run("pnpm --silent check");

  await Promise.all(Object.entries(LINT).map(([file, [code]]) => write(file, `${code}\n`)));
  await write("packages/design/src/unformatted.ts", "export const value   =  1\n");
  await write("docs/no-row.md", "[file](gone.md) [heading](testing.md#gone) `packages/gone`\n");
  await change("packages/design/package.json", '"./src/index.ts"', '{ ".": "./src/index.ts" }');
  await change("packages/text/tsconfig.json", '"include"', '"compilerOptions": {}, "include"');
  // Assembled here, because check-repo reads this file too.
  const directive = "oxlint-disable";
  await write("packages/text/src/no-rule.ts", `/* ${directive} */\nexport const value = 1;\n`);
  await write("apps/web/src/left.css", ".row { margin-left: 1rem; }\n");
  await write("apps/web/src/left-class.css", ".row { @apply pl-4; }\n");
  await write("apps/web/src/dark.css", ".row { @apply dark:bg-muted; }\n");
  await write("apps/web/src/components/ui/not-shown.tsx", "export const value = 1;\n");
  await write("apps/web/src/color.css", ".row { color: #333; }\n");
  await write(
    "apps/web/src/new-words.tsx",
    `import { Trans } from "@lingui/react/macro";\nexport const Row = () => <Trans>New words</Trans>;\n`,
  );
  await write("packages/sources/src/index.ts", "export const nobodyUsesThis = 1;\n");
  await write("message.txt", "Added a thing\n");
  await write(
    "apps/android/modules/planted/expo-module.config.json",
    '{ "platforms": ["android"], "android": { "modules": ["planted.Planted"] } }\n',
  );
  // Expo overlooks a module without this file.
  await write("apps/android/modules/planted/android/build.gradle", "\n");
  await change(
    "apps/android/src/styles.css",
    "--color-secondary: var(--secondary);",
    "--color-secondary: var(--secondary);\n  /*\n  --color-secondary-foreground: var(--foreground);\n  */",
  );
  await change("apps/android/src/tokens.css", "#edf5f7", "light-dark(white, black)");
  await change("AGENTS.md", "](docs/downloads.md) |", "](docs/downloads.md) | |");
  await change(
    "tools/package.json",
    '"yaml": "2.9.1"',
    '"yaml": "^2.9.1", "@formatjs/intl-pluralrules": "7.2.2"',
  );
  await change("tools/package.json", '"effect": "catalog:"', '"effect": "4.2.1"');

  const commands: Record<string, () => Promise<Result>> = {
    format: () => run("pnpm exec effect-tsgo vp fmt --check"),
    lint: () => run("pnpm exec effect-tsgo vp lint --format json"),
    unused: () => run("pnpm --silent check:unused"),
    docs: () => run("pnpm --silent check:docs"),
    repo: () => run("pnpm --silent check:repo"),
    text: () => run("pnpm --silent check:text"),
    bundle: () => run("pnpm --filter @soundfold/android bundle"),
    message: () => run("pnpm exec commitlint", "Added a thing"),
    scope: () => run("pnpm exec commitlint", "feat(player): add a thing"),
    fixup: () => run("pnpm exec commitlint", "fixup! feat: add a thing"),
    hook: () => run("sh .githooks/commit-msg message.txt"),
    push: () => run("sh .githooks/pre-push", "refs/heads/x 1 refs/heads/develop 2\n"),
    goodMessage: () => run("pnpm exec commitlint", "feat(core): add a thing"),
  };
  await Promise.all(
    Object.entries(commands).map(async ([name, start]) => {
      results[name] = await start();
    }),
  );
  // About 90 seconds alone, and over two minutes beside an Android build.
}, 300_000);

// React Native alone is tens of thousands of files.
afterAll(() => rm(copy, { recursive: true, force: true }), 120_000);

it("passes before anything is broken", () => {
  expect(results.clean).toMatchObject({ code: 0 });
  expect(results.goodMessage).toMatchObject({ code: 0 });
});

function lintDiagnostics() {
  const { diagnostics } = JSON.parse(results.lint?.output ?? "") as {
    diagnostics: Array<{ filename: string; code?: string; message: string }>;
  };
  return diagnostics;
}

describe("lint and types", () => {
  it.each(Object.entries(LINT))("%s", (file, [, ...rules]) => {
    const reported = lintDiagnostics()
      .filter(({ filename }) => filename.replaceAll("\\", "/").endsWith(file))
      .map(({ code, message }) => code ?? message);
    // Each rule as often as it is listed.
    for (const rule of rules) {
      expect(reported).toContain(rule);
      reported.splice(reported.indexOf(rule), 1);
    }
  });

  it("reports only missing colors in Android class strings", () => {
    const reported = lintDiagnostics()
      .filter(({ code }) => code === "soundfold(no-unknown-android-color)")
      .map(({ message }) => message.split('"')[1]);
    expect(reported).toHaveLength(2);
    expect(reported).toEqual(
      expect.arrayContaining(["active:bg-red-500/50!", "text-secondary-foreground"]),
    );
  });
});

it("has a case for each rule that vite.config.ts turns on", () => {
  const { rules: everywhere = {}, overrides = [] } = config.lint ?? {};
  // Effect's checker picks these, so they aren't ours to prove.
  const preset = new Set(Object.keys(effectRules.rules ?? {}));
  const chosen = Object.entries(everywhere).filter(([rule]) => !preset.has(rule));
  const scopes = [
    { files: ["**"], rules: Object.fromEntries(chosen) },
    ...overrides.map(({ files, rules = {} }) => ({ files, rules })),
  ];
  const missing = scopes.flatMap(({ files, rules }) => {
    const cases = new Set(
      Object.entries(LINT)
        .filter(([file]) => files.some((pattern) => path.matchesGlob(file, pattern)))
        .flatMap(([, [, ...reported]]) => reported),
    );
    return Object.entries(rules)
      .filter(([, setting]) => (Array.isArray(setting) ? setting[0] : setting) !== "off")
      .map(([rule]) => rule.replace(/^([^/]+)\/(.+)$/u, "$1($2)"))
      .filter((rule) => !cases.has(rule))
      .map((rule) => `${files.join(", ")}: ${rule}`);
  });
  expect(missing).toEqual([]);
});

it.each([
  ["format", "unformatted.ts"],
  ["unused", "packages/design/src/unformatted.ts"],
  ["unused", "@formatjs/intl-pluralrules  tools/package.json"],
  ["unused", "nobodyUsesThis"],
  ["docs", "docs/no-row.md has no row"],
  ["docs", "links to gone.md, which doesn't exist"],
  ["docs", "links to testing.md#gone, but docs/testing.md has no such heading"],
  ["docs", "names `packages/gone`, which doesn't exist"],
  ["repo", "pin yaml to an exact version"],
  ["repo", "list effect once in pnpm's catalog"],
  ["repo", '"exports" must be only'],
  ["repo", "packages/text/tsconfig.json must be exactly"],
  ["repo", "packages/text/src/no-rule.ts: name the one lint rule"],
  ["repo", 'apps/web/src/left.css: write "left"'],
  ["repo", 'apps/web/src/left-class.css: write "left"'],
  ["repo", "apps/web/src/color.css: use a theme color"],
  ["repo", "apps/web/src/dark.css: replace dark: classes"],
  ["repo", "apps/web/src/components/ui/not-shown.tsx: show it in"],
  ["repo", "planted adds native code"],
  ["repo", "apps/android/src/tokens.css doesn't match"],
  ["lint", "Only the Android playback folder may import react-native-audio-browser."],
  ["bundle", "Uniwind couldn't read a style"],
  ["text", "out-of-sync"],
  ["message", "type may not be empty"],
  ["scope", "scope must be one of"],
  ["fixup", "type may not be empty"],
  ["hook", "type may not be empty"],
  ["push", "Push to develop blocked"],
  ["docs", "docs/downloads.md has no row"],
])("%s: %s", (name, message) => {
  expect(results[name]?.code).toBe(1);
  expect(results[name]?.output).toContain(message);
});
