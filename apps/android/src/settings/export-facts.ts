import type { ExportFacts } from "@soundfold/core";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { appOpened, settings } from "../start-up.ts";

/** Which Soundfold this is, for an export and a report. */
export const thisApp = {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- The export and the report are in English.
  app: "Android phone",
  version: Constants.expoConfig?.version ?? "unknown",
} satisfies Partial<ExportFacts>;

const system =
  Platform.OS === "android"
    ? // oxlint-disable-next-line lingui/no-unlocalized-strings -- As above.
      `${Platform.constants.Manufacturer} ${Platform.constants.Model}, Android ${Platform.constants.Release}`
    : Platform.OS;

/**
 * What an export says besides the record, as it is now. It doesn't come from what the screens share,
 * because a crash can have taken that away. Nothing is drawn before the app has opened.
 */
export async function exportFacts(): Promise<ExportFacts> {
  const running = await appOpened;
  return { ...thisApp, system, settings: settings.state.getState(), running };
}
