import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { MusicLibraryContext } from "../library/use-music-library.ts";
import { SourceContext } from "../sources/use-source.ts";
import { appOpened } from "../start-up.ts";

export default function RootLayout() {
  const [running, setRunning] = useState<Awaited<typeof appOpened>>();
  useEffect(() => void appOpened.then(setRunning), []);
  // Too short to see. A screen drawn earlier could be light first and dark a moment later.
  if (!running) return null;
  return (
    <I18nProvider i18n={i18n}>
      <SafeAreaListener onChange={({ insets }) => Uniwind.updateInsets(insets)}>
        <StatusBar style="auto" />
        <SourceContext.Provider value={running.sources}>
          <MusicLibraryContext.Provider value={running.musicLibrary}>
            <Stack screenOptions={{ headerShown: false }} />
          </MusicLibraryContext.Provider>
        </SourceContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}
