import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import type { MusicConnectionState } from "@soundfold/core";
import { MusicConnectionContext } from "../sources/use-music-connection.ts";
import { appOpened } from "../start-up.ts";

export default function RootLayout() {
  const [connection, setConnection] = useState<MusicConnectionState>();
  useEffect(() => void appOpened.then(setConnection), []);
  // Too short to see. A screen drawn earlier could be light first and dark a moment later.
  if (!connection) return null;
  return (
    <I18nProvider i18n={i18n}>
      <SafeAreaListener onChange={({ insets }) => Uniwind.updateInsets(insets)}>
        <StatusBar style="auto" />
        <MusicConnectionContext.Provider value={connection}>
          <Stack screenOptions={{ headerShown: false }} />
        </MusicConnectionContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}
