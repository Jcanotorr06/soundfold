import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { lingui } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const require = createRequire(import.meta.url);
// oxlint-disable-next-line typescript/no-unsafe-assignment -- The workspace package owns the release version.
const rootPackage: { readonly version: string } = require("../../package.json");
const licenceCommand = fileURLToPath(new URL("../../tools/shipped-licences.ts", import.meta.url));
const styles = readFileSync(new URL("./src/styles.css", import.meta.url), "utf8");
// Vite folds stylesheet imports into one asset, so they aren't in the list of rendered JS modules.
const styleModules = [...styles.matchAll(/^@import "([^".][^"]*)"/gmu)].map(([, specifier]) =>
  require.resolve(specifier ?? ""),
);
const licences = (app: string, modules: string[] = []) =>
  execFileSync(process.execPath, [licenceCommand, app], {
    input: [...modules, ...styleModules].join("\n"),
    encoding: "utf8",
  });

export default defineConfig(({ mode }) => ({
  define: { "import.meta.env.SOUNDFOLD_VERSION": JSON.stringify(rootPackage.version) },
  // Adds the pages for development to the finished build, for the journeys. A plain build leaves
  // them out.
  build:
    mode === "development-pages"
      ? {
          emptyOutDir: false,
          rolldownOptions: {
            input: [
              "component-sheet/index.html",
              "core-checks/index.html",
              "cover-light/index.html",
              "notices/index.html",
              "player-development/index.html",
            ],
          },
        }
      : {},
  // Playwright runs the journeys.
  test: { include: ["tests/*.test.ts"] },
  // The words live inside this package, and pnpm can install it once for the app and once for
  // packages/text. With two copies in the build, the page stays blank.
  resolve: { dedupe: ["@lingui/core"] },
  plugins: [
    // Before React Compiler, which would otherwise see Lingui's macros instead of ordinary code.
    lingui({
      configPath: "../../lingui.config.ts",
      macroTransform: true,
      failOnMissing: true,
      failOnCompileError: true,
    }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    {
      name: "shipped-licences",
      configureServer(server) {
        server.middlewares.use("/licences", (request, response, next) => {
          const app =
            request.url === "/soundfold.txt"
              ? "soundfold"
              : request.url === "/third-party.txt"
                ? "web"
                : undefined;
          if (app === undefined) return next();
          const files = [...server.environments.client.moduleGraph.idToModuleMap.keys()];
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end(licences(app, files));
        });
      },
      generateBundle(_, bundle) {
        const source = readFileSync(
          new URL("../../packages/design/src/LICENSE.phosphor", import.meta.url),
        );
        this.emitFile({ type: "asset", fileName: "licences/phosphor.txt", source });
        if (mode === "development-pages") return;
        const files = Object.values(bundle).flatMap((entry) =>
          entry.type === "chunk" ? Object.keys(entry.modules) : [],
        );
        this.emitFile({
          type: "asset",
          fileName: "licences/soundfold.txt",
          source: licences("soundfold"),
        });
        this.emitFile({
          type: "asset",
          fileName: "licences/third-party.txt",
          source: licences("web", files),
        });
      },
    },
  ],
}));
