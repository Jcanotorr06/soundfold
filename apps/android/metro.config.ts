import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { getDefaultConfig, type MetroConfig } from "expo/metro-config";
import { withUniwindConfig } from "uniwind/metro";

import { fontFiles } from "./fonts/font-files.ts";

process.env.LINGUI_CONFIG ??= fileURLToPath(import.meta.resolve("../../lingui.config.ts"));

const licenceCommand = fileURLToPath(new URL("../../tools/shipped-licences.ts", import.meta.url));
const defaults: MetroConfig = getDefaultConfig(import.meta.dirname, {
  unstable_beforeAssetSerializationPlugins: [
    ({ graph, premodules }) => {
      const prelude = premodules[0];
      if (prelude === undefined) return premodules;
      const modules = [...graph.dependencies.keys(), ...premodules.map(({ path }) => path)];
      const notices = execFileSync(
        process.execPath,
        [licenceCommand, "android", ...Object.values(fontFiles)],
        { input: modules.join("\n"), encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
      ).trim();
      const code = `globalThis.readSoundfoldLicences = () => ${notices};`
        .replaceAll("\u2028", "\\u2028")
        .replaceAll("\u2029", "\\u2029");
      return [
        ...premodules,
        {
          path: "\0polyfill:soundfold-licences",
          dependencies: new Map(),
          inverseDependencies: prelude.inverseDependencies,
          getSource: () => Buffer.from(code),
          output: [{ type: "js/script/virtual", data: { code, lineCount: 1, map: [] } }],
        },
      ];
    },
  ],
});
const config: MetroConfig = {
  ...defaults,
  transformer: {
    ...defaults.transformer,
    // Turns the English text file into code, as Lingui's Vite plugin does for the web app.
    babelTransformerPath: fileURLToPath(import.meta.resolve("@lingui/metro-transformer/expo")),
  },
  resolver: {
    ...defaults.resolver,
    sourceExts: [...defaults.resolver.sourceExts, "po"],
    // The words live inside this package, and pnpm can install it once for the app and once for
    // packages/text. With two copies in the app, screens show message IDs instead of words.
    resolveRequest: (context, name, platform) =>
      (defaults.resolver.resolveRequest ?? context.resolveRequest)(
        name === "@lingui/core" ? { ...context, originModulePath: import.meta.filename } : context,
        name,
        platform,
      ),
  },
};

export default withUniwindConfig(config, {
  cssEntryFile: "./src/styles.css",
  // Names our themes for TypeScript. The build makes it, so it stays out of the repo.
  dtsFile: "./node_modules/uniwind-types.d.ts",
});
