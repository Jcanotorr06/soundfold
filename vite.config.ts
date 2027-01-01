import { strict as effectRules } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";

const TESTS = ["**/*.{test,spec}.{ts,tsx}"];

// Starting an Effect belongs to an app's startup file and its command hook, never to a package.
const EFFECT_RUNNERS = [
  "runCallback",
  "runCallbackWith",
  "runFork",
  "runForkWith",
  "runPromise",
  "runPromiseExit",
  "runPromiseExitWith",
  "runPromiseWith",
  "runSync",
  "runSyncExit",
  "runSyncExitWith",
  "runSyncWith",
].map((property) => ({
  object: "Effect",
  property,
  message: "Return the Effect. Only an app starts one.",
}));

const CLOCK_READS = [
  { object: "Date", property: "now", message: "Read the time from Effect's Clock." },
  { object: "Temporal", property: "Now", message: "Read the time from Effect's Clock." },
];

const NATIVE_IMPORTS = [
  "expo",
  "expo/**",
  "expo-*",
  "expo-*/**",
  "@expo/**",
  "react-native",
  "react-native/**",
  "react-native-*",
  "react-native-*/**",
  "@react-native-*/**",
  "@react-native/**",
  "uniwind",
  "uniwind/**",
];

const PACKAGE_IMPORT_PATTERNS = [
  {
    group: ["react", "react/*", "react-*", "@react-*/**", ...NATIVE_IMPORTS],
    message: "The packages have no React, DOM or native code.",
  },
];

const RESTRICTED_IMPORTS = [
  { name: "effect", message: 'Import one module, as in import * as Effect from "effect/Effect".' },
  { name: "zustand", message: "Use zustand/vanilla, which has no React in it." },
  { name: "expo/fetch", message: "Use deviceFetch, which keeps no reply on the device." },
];

/** Finds the single lowercase words on a screen that lingui/no-unlocalized-strings lets through. */
function noLiterals(...restrictedAttributes: Array<string>): ["error", object] {
  return ["error", { restrictedAttributes, elementOverrides: { Trans: { allowElement: true } } }];
}

const PACKAGE_IMPORT_PATHS = [
  ...RESTRICTED_IMPORTS,
  { name: "effect/ManagedRuntime", message: "Return the Effect. Only an app starts one." },
  { name: "effect/Runtime", message: "Return the Effect. Only an app starts one." },
];

export default defineConfig({
  fmt: {
    // Formatting pads every table row, so changing one cell would rewrite the whole table.
    ignorePatterns: ["**/*.md"],
  },
  staged: {
    "*": "vp check --fix --no-error-on-unmatched-pattern",
  },
  lint: {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the linter that effect-tsgo starts has Effect's plugin, so Vite+'s types lack it.
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "effecttsgo" as never],
    jsPlugins: [
      "./tools/lint-plugin/index.ts",
      "@shadcn/lint",
      "eslint-plugin-lingui",
      "eslint-plugin-react-native-a11y",
    ],
    options: {
      typeAware: true,
      typeCheck: true,
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
    },
    categories: { correctness: "error", suspicious: "error", perf: "error" },
    rules: {
      ...effectRules.rules,
      "effecttsgo/any-unknown-in-error-context": "error",
      "effecttsgo/prefer-namespace-import": "error",

      "typescript/ban-ts-comment": "error",
      // TypeScript checks this itself (noImplicitReturns), and knows when a switch has handled every case.
      "typescript/consistent-return": "off",
      "typescript/triple-slash-reference": [
        "error",
        { lib: "never", path: "never", types: "never" },
      ],
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-type-assertion": "error",
      // A default case would hide a member added to the union later.
      "typescript/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false },
      ],

      "eslint/no-restricted-imports": ["error", { paths: RESTRICTED_IMPORTS }],
      "import/no-cycle": ["error", { ignoreTypes: false }],
      "import/no-default-export": "error",
      "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],
      "unicorn/filename-case": ["error", { case: "kebabCase" }],

      "soundfold/no-manual-memo": "error",
      "soundfold/no-reexport-file": "error",
      "soundfold/require-disable-reason": "error",
    },
    overrides: [
      {
        // These tools read a default export.
        files: ["*.config.ts", "tools/lint-plugin/index.ts"],
        rules: { "import/no-default-export": "off" },
      },
      {
        files: ["apps/**", "packages/**"],
        rules: { "soundfold/package-boundaries": "error" },
      },
      {
        files: ["packages/**"],
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            {
              paths: PACKAGE_IMPORT_PATHS,
              patterns: PACKAGE_IMPORT_PATTERNS,
            },
          ],
          "eslint/no-restricted-properties": ["error", ...EFFECT_RUNNERS],
          "soundfold/no-hermes-unsupported-apis": "error",
          // Asks for toSorted, which Hermes lacks.
          "unicorn/no-array-sort": "off",
        },
      },
      {
        files: ["packages/core/**", "packages/sources/**"],
        // Timers and fetch need no rule here, because the packages are type-checked without them.
        rules: {
          "eslint/no-restricted-properties": ["error", ...EFFECT_RUNNERS, ...CLOCK_READS],
          "effecttsgo/async-function": "error",
          "effecttsgo/global-date": "error",
          "effecttsgo/global-date-in-effect": "error",
          "effecttsgo/new-promise": "error",
          "soundfold/no-exceptions": "error",
        },
      },
      {
        files: ["apps/web/**"],
        plugins: ["react", "jsx-a11y"],
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            {
              paths: RESTRICTED_IMPORTS,
              patterns: [{ group: NATIVE_IMPORTS, message: "The web app has no native code." }],
            },
          ],
          // The JSX transform imports what it needs.
          "react/react-in-jsx-scope": "off",
          "react/jsx-no-literals": noLiterals(
            "alt",
            "aria-description",
            "aria-label",
            "placeholder",
            "title",
          ),
          "shadcn/no-restyle": ["error", { allow: ["layout"] }],
          "shadcn/no-raw-colors": "error",
          // Only for colors, such as bg-[#333], and for shadows, which hold colors too.
          "shadcn/no-arbitrary-values": [
            "error",
            { allow: ["layout", "spacing", "typography", "shape", "motion"] },
          ],
          "shadcn/no-inline-styles": "error",
          "soundfold/no-dark-variant": "error",
          "soundfold/no-link-in-button": "error",
          "soundfold/no-left-right": "error",
        },
      },
      {
        files: ["apps/android/**"],
        plugins: ["react"],
        rules: {
          // The JSX transform imports what it needs.
          "react/react-in-jsx-scope": "off",
          "react/jsx-no-literals": noLiterals(
            "accessibilityHint",
            "accessibilityLabel",
            "alt",
            "aria-label",
            "placeholder",
            "title",
          ),
          // The style of Expo's StatusBar is a word, such as "auto".
          "react/style-prop-object": ["error", { allow: ["StatusBar"] }],
          // docs/code-rules.md#accessibility-and-text says why the plugin's other rules are off.
          "react-native-a11y/has-valid-accessibility-actions": "error",
          "react-native-a11y/has-valid-accessibility-descriptors": "error",
          "react-native-a11y/no-nested-touchables": "error",
          "soundfold/no-hermes-unsupported-apis": "error",
          "soundfold/no-left-right": "error",
          "soundfold/no-unknown-android-color": "error",
          // Asks for toSorted, which Hermes lacks.
          "unicorn/no-array-sort": "off",
        },
      },
      {
        // Expo Router reads a default export from each route, and Expo from each plugin.
        files: ["apps/android/src/app/**", "apps/android/plugins/**"],
        rules: { "import/no-default-export": "off" },
      },
      {
        // These set the app up before any other code runs.
        files: ["apps/android/src/index.ts", "apps/android/src/start-up.ts"],
        rules: { "import/no-unassigned-import": "off" },
      },
      {
        files: ["apps/*/src/**", "packages/text/src/**"],
        rules: {
          "lingui/no-unlocalized-strings": [
            "error",
            {
              // One lowercase word is a value in code, such as "music" or "/".
              ignore: ["^(?![A-Z])\\S+$"],
              // Uniwind adds others, such as contentContainerClassName.
              // The browser reads aria-keyshortcuts, and nobody sees it.
              ignoreNames: [{ regex: { pattern: "className$", flags: "i" } }, "aria-keyshortcuts"],
              // cva holds lists of classes, and the last three take SQL.
              ignoreFunctions: ["Error", "cva", "*.execAsync", "*.getFirstAsync", "*.runAsync"],
            },
          ],
        },
      },
      {
        files: TESTS,
        rules: {
          // Effect labels @effect/vitest and effect/testing unstable. The import rule below still
          // blocks its other unstable folders, such as effect/http.
          "effecttsgo/unstable-api-usage": "off",
          "soundfold/no-fixed-wait-or-retry": "error",
          "typescript/no-unsafe-type-assertion": "off",
        },
      },
      {
        files: TESTS.map((test) => `packages/${test}`),
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            {
              paths: PACKAGE_IMPORT_PATHS,
              patterns: [
                ...PACKAGE_IMPORT_PATTERNS,
                {
                  group: ["effect/*/**", "!effect/testing/**"],
                  message: "Effect labels this unstable.",
                },
              ],
            },
          ],
        },
      },
      {
        // Retries can also be turned on for every test at once.
        files: ["**/vite.config.ts"],
        rules: { "soundfold/no-fixed-wait-or-retry": "error" },
      },
    ],
  },
});
