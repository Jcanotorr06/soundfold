import { defineConfig } from "@lingui/cli";
import { formatter } from "@lingui/format-po";

export default defineConfig({
  sourceLocale: "en",
  locales: ["en"],
  catalogs: [
    {
      path: "<rootDir>/packages/text/src/locales/{locale}",
      include: ["<rootDir>/apps/*/src/**/*.{ts,tsx}", "<rootDir>/packages/text/src"],
    },
  ],
  // Line numbers would make the file out of date whenever the code above a message moves.
  format: formatter({ lineNumbers: false }),
});
