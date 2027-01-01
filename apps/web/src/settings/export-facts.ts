import type { ExportFacts } from "@soundfold/core";

import { activeTab, settings } from "../start-up.ts";

/** Which Soundfold this is, for an export and a report. */
export const thisApp = {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- The export and the report are in English.
  app: "Browser",
  version: import.meta.env.SOUNDFOLD_VERSION,
} satisfies Partial<ExportFacts>;

/** What an export says besides the record, as it is now. */
export function exportFacts(): ExportFacts {
  const tab = activeTab.state.getState();
  return {
    ...thisApp,
    system: navigator.userAgent,
    settings: settings.state.getState(),
    ...(tab.status === "active" ? { running: tab.running } : {}),
  };
}
