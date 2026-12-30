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
const stylesheet = fileURLToPath(new URL("./src/styles.css", import.meta.url));
let resolveStyle: (id: string, importer: string) => Promise<string | undefined>;

// Bundled CSS imports no longer appear individually in the list of rendered modules.
async function stylesheetModules() {
  const visited = new Set<string>();
  async function visit(file: string): Promise<void> {
    if (visited.has(file)) return;
    visited.add(file);
    const css = readFileSync(file, "utf8").replaceAll(/\/\*[\s\S]*?\*\//gu, "");
    const imports = css.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s;)]+))/gu);
    await Promise.all(
      [...imports].map(async ([, double, single, bare]) => {
        const id = double ?? single ?? bare;
        if (id === undefined || /^(?:[\w+.-]+:|\/\/)/u.test(id)) return;
        const resolved = await resolveStyle(id, file);
        if (resolved?.endsWith(".css")) await visit(resolved);
      }),
    );
  }
  await visit(stylesheet);
  return [...visited];
}

// Rolldown's helpers are virtual modules, without a package path in the bundle.
const bundlerRuntime = createRequire(require.resolve("vite-plus")).resolve("rolldown");
const licences = (app: string, modules: string[] = []) =>
  execFileSync(process.execPath, [licenceCommand, app], {
    input: [...modules, bundlerRuntime].join("\n"),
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
      configResolved(config) {
        // Follow the same stylesheet exports and package fields as Tailwind.
        resolveStyle = config.createResolver({
          extensions: [".css"],
          mainFields: ["style"],
          conditions: ["style", "development|production"],
          tryIndex: false,
          preferRelative: true,
        });
      },
      configureServer(server) {
        server.middlewares.use("/licences", (request, response, next) => {
          const app =
            request.url === "/soundfold.txt"
              ? "soundfold"
              : request.url === "/third-party.txt"
                ? "web"
                : undefined;
          if (app === undefined) return next();
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          if (app === "soundfold") {
            response.end(licences(app));
            return;
          }
          const files = [...server.environments.client.moduleGraph.idToModuleMap.keys()];
          void stylesheetModules()
            .then((styles) => response.end(licences(app, [...files, ...styles])))
            .catch(next);
        });
      },
      async generateBundle(_, bundle) {
        const source = readFileSync(
          new URL("../../packages/design/src/LICENSE.phosphor", import.meta.url),
        );
        this.emitFile({ type: "asset", fileName: "licences/phosphor.txt", source });
        if (mode === "development-pages") return;
        const modules = Object.values(bundle).flatMap((entry) =>
          entry.type === "chunk" ? Object.keys(entry.modules) : [],
        );
        const stylesheets = await stylesheetModules();
        this.emitFile({
          type: "asset",
          fileName: "licences/soundfold.txt",
          source: licences("soundfold"),
        });
        this.emitFile({
          type: "asset",
          fileName: "licences/third-party.txt",
          source: licences("web", [...modules, ...stylesheets]),
        });
      },
    },
  ],
}));
