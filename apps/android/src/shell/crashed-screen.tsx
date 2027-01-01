import { useLingui } from "@lingui/react/macro";
import { logCrash } from "@soundfold/core";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";

import { SecondaryButton } from "../components/secondary-button.tsx";
import { ExportDiagnostics } from "../settings/export-diagnostics.tsx";
import { useCommand } from "../use-command.ts";
import { Screen } from "./screen.tsx";

/**
 * Stands in place of a screen that couldn't be drawn. The core and the player run on, and Reload draws the
 * screen again.
 */
export function CrashedScreen({ error, retry }: ErrorBoundaryProps) {
  const { t } = useLingui();
  const run = useCommand();
  const heading = t`Something went wrong`;
  useEffect(() => void run(logCrash(error)), [error, run]);
  // What TalkBack was on has gone.
  useEffect(() => AccessibilityInfo.announceForAccessibility(heading), [heading]);
  return (
    <Screen heading={heading} intro={t`This screen stopped working.`}>
      <View className="mt-section gap-4">
        <SecondaryButton text={t`Reload`} onPress={() => void retry()} />
        <ExportDiagnostics />
      </View>
    </Screen>
  );
}
