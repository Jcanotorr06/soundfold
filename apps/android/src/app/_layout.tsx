import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { playerCover } from "@soundfold/core";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useState } from "react";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { CoverLight } from "../cover-light/cover-light.tsx";
import { LibrariesContext, useCoverSource } from "../library/use-library.ts";
import { CoreContext, useListening } from "../playback/use-player.ts";
import { SearchContext } from "../search/use-search.ts";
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
                <SearchContext.Provider value={running.search}>
                  <PlayerLight>
                    <Stack screenOptions={{ headerShown: false }}>
                      <Stack.Screen name="player" options={{ animation: "slide_from_bottom" }} />
                    </Stack>
                  </PlayerLight>
                </SearchContext.Provider>
              </HomeContext.Provider>
            </CoreContext.Provider>
          </LibrariesContext.Provider>
        </SourceContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}

/** Lights the player, open or collapsed, from the cover of what is played, or of the first thing it offers. */
function PlayerLight({ children }: { readonly children: ReactNode }) {
  const coverId = useListening((state) => playerCover(state)?.coverId);
  const library = useListening((state) => playerCover(state)?.library);
  const cover = useCoverSource(coverId, library);
  return <CoverLight cover={cover}>{children}</CoverLight>;
}
