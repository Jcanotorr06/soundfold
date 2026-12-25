import { definePlugin } from "vite-plus/lint/plugins";

import { noExceptions } from "./no-exceptions.ts";
import { noFixedWaitOrRetry } from "./no-fixed-wait-or-retry.ts";
import { noHermesUnsupportedApis } from "./no-hermes-unsupported-apis.ts";
import { noLeftRight } from "./no-left-right.ts";
import { noManualMemo } from "./no-manual-memo.ts";
import { noReexportFile } from "./no-reexport-file.ts";
import { packageBoundaries } from "./package-boundaries.ts";
import { requireDisableReason } from "./require-disable-reason.ts";

// Soundfold's own lint rules, used as `soundfold/*` in the root vite.config.ts.
export default definePlugin({
  meta: { name: "soundfold" },
  rules: {
    "no-exceptions": noExceptions,
    "no-fixed-wait-or-retry": noFixedWaitOrRetry,
    "no-hermes-unsupported-apis": noHermesUnsupportedApis,
    "no-left-right": noLeftRight,
    "no-manual-memo": noManualMemo,
    "no-reexport-file": noReexportFile,
    "package-boundaries": packageBoundaries,
    "require-disable-reason": requireDisableReason,
  },
});
