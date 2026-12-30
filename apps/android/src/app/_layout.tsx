import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useState } from "react";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { CoverLight } from "../cover-light/cover-light.tsx";
import { LibrariesContext, useCoverSource } from "../library/use-library.ts";
import { CoreContext, useCurrentTrack, useListening } from "../playback/use-player.ts";
import { HomeContext } from "../shell/use-home.ts";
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
          <LibrariesContext.Provider value={running.libraries}>
            <CoreContext.Provider value={running.core}>
              <HomeContext.Provider value={running.home}>
                <PlayerLight>
                  <Stack screenOptions={{ headerShown: false }}>
                    <Stack.Screen name="player" options={{ animation: "slide_from_bottom" }} />
                  </Stack>
                </PlayerLight>
              </HomeContext.Provider>
            </CoreContext.Provider>
          </LibrariesContext.Provider>
        </SourceContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}

/** Lights the player, open or collapsed, from the cover of what is played. */
function PlayerLight({ children }: { readonly children: ReactNode }) {
  const spokenCoverId = useListening(({ book, episode }) => (book ?? episode?.show)?.coverId);
  const track = useCurrentTrack();
  // Books and Shows share their covers.
  const cover = useCoverSource(track ? track.coverId : spokenCoverId, track ? "music" : "books");
  return <CoverLight cover={cover}>{children}</CoverLight>;
}
