import { readFileSync } from "node:fs";

import type { ConfigContext } from "expo/config";

// oxlint-disable-next-line typescript/no-unsafe-assignment -- The workspace package owns the release version.
const { version }: { readonly version: string } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

export default ({ config }: ConfigContext) => ({ ...config, version });
