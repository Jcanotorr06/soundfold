import { readFileSync } from "node:fs";

import { lingui } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => ({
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
      // The licence of the icons asks for its notice in every copy of them.
      name: "phosphor-licence",
      generateBundle() {
        const source = readFileSync(
          new URL("../../packages/design/src/LICENSE.phosphor", import.meta.url),
        );
        this.emitFile({ type: "asset", fileName: "licences/phosphor.txt", source });
      },
    },
  ],
}));
