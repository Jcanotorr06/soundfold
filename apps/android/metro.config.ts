import { fileURLToPath } from "node:url";

import { getDefaultConfig, type MetroConfig } from "expo/metro-config";
import { withUniwindConfig } from "uniwind/metro";

process.env.LINGUI_CONFIG ??= fileURLToPath(import.meta.resolve("../../lingui.config.ts"));

const defaults: MetroConfig = getDefaultConfig(import.meta.dirname);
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
