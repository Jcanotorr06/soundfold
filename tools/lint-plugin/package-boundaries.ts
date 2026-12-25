import { readFileSync } from "node:fs";
import * as path from "node:path";

import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const SCOPE = "@soundfold/";

// What each app and package may import from this repo. The table and the reasons are in
// docs/client-architecture.md#repo-layout-and-module-boundaries.
const ALLOWED: Record<
  string,
  { readonly packages: ReadonlyArray<string>; readonly typesOnly?: true }
> = {
  core: { packages: [] },
  sources: { packages: ["core"] },
  design: { packages: [] },
  text: { packages: ["core"], typesOnly: true },
  web: { packages: ["core", "sources", "design", "text"] },
  android: { packages: ["core", "sources", "design", "text"] },
};

const FOLDER = /^(.*[\\/](?:apps|packages)[\\/]([^\\/]+))[\\/]/u;

const declared = new Map<string, ReadonlySet<string>>();

// Without this, a package could import whatever the root of the repo has installed.
function declaredBy(root: string): ReadonlySet<string> {
  const known = declared.get(root);
  if (known) return known;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pnpm has already rejected a manifest with another shape.
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
    readonly dependencies?: Record<string, string>;
    readonly devDependencies?: Record<string, string>;
  };
  const names = new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }));
  declared.set(root, names);
  return names;
}

export const packageBoundaries = defineRule({
  meta: { type: "problem" },
  create(context) {
    const [, root, name] = FOLDER.exec(context.filename) ?? [];
    if (root === undefined || name === undefined) return {};
    const androidPlayback =
      name === "android" &&
      path.relative(root, context.filename).split(path.sep).slice(0, 2).join("/") ===
        "src/playback";

    function check(source: ESTree.Node | null, typeOnly: boolean) {
      if (source?.type !== "Literal" || typeof source.value !== "string") return;
      const specifier = source.value;
      const report = (message: string) => context.report({ node: source, message });

      if (specifier.startsWith(".")) {
        const target = path.resolve(path.dirname(context.filename), specifier);
        if (path.relative(root ?? "", target).startsWith("..")) {
          report("Import another package by its name, not by a path out of this folder.");
        }
        return;
      }
      // This package's own files, by a name from "imports" in its package.json.
      if (specifier.startsWith("#")) return;
      const dependency = specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
      if (dependency === "react-native-audio-browser" && !androidPlayback) {
        report("Only the Android playback folder may import react-native-audio-browser.");
        return;
      }
      if (!specifier.startsWith("node:") && !declaredBy(root ?? "").has(dependency)) {
        report(`Declare ${dependency} in this package's package.json.`);
      }
      if (!specifier.startsWith(SCOPE)) return;
      const [imported = "", ...inside] = specifier.slice(SCOPE.length).split("/");
      const allowed = ALLOWED[name ?? ""];
      if (inside.length > 0) report(`Import from ${SCOPE}${imported}, its public entry file.`);
      if (!allowed?.packages.includes(imported)) report(`${name} may not import ${imported}.`);
      else if (allowed.typesOnly && !typeOnly)
        report(`${name} may import only types from ${imported}.`);
    }

    return {
      ImportDeclaration: (node) => check(node.source, node.importKind === "type"),
      ExportNamedDeclaration: (node) => check(node.source, node.exportKind === "type"),
      ExportAllDeclaration: (node) => check(node.source, node.exportKind === "type"),
      ImportExpression: (node) => check(node.source, false),
    };
  },
});
