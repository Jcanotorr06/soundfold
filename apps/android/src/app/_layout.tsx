import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { playerCover } from "@soundfold/core";
import { type ErrorBoundaryProps, Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useState } from "react";
import { Linking } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { CoverLight } from "../cover-light/cover-light.tsx";
import { DownloadsContext } from "../downloads/use-downloads.ts";
import {
  DownloadedLibrariesContext,
  LibrariesContext,
  useCoverSource,
} from "../library/use-library.ts";
import { isPlayerLink } from "../playback/player-link.ts";
import { CoreContext, useListening } from "../playback/use-player.ts";
import { SearchContext } from "../search/use-search.ts";
import { CrashedScreen } from "../shell/crashed-screen.tsx";
import { HomeContext } from "../shell/use-home.ts";
import { RefreshContext } from "../sources/pull-to-refresh.tsx";
import { SourceContext } from "../sources/use-source.ts";
import { appOpened } from "../start-up.ts";

/** Stands in for any screen that crashes, and leaves the bars around it. */
export const unstable_settings = { screenErrorBoundary: CrashedScreen };

/** For the rest, such as the bars. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <I18nProvider i18n={i18n}>
      <CrashedScreen {...props} />
    </I18nProvider>
  );
}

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
          <RefreshContext.Provider value={running.refresh}>
            <LibrariesContext.Provider value={running.libraries}>
              <DownloadsContext.Provider value={running.downloads}>
                <DownloadedLibrariesContext.Provider value={running.downloaded}>
                  <CoreContext.Provider value={running.core}>
                    <HomeContext.Provider value={running.home}>
                      <SearchContext.Provider value={running.search}>
                        <PlayerLight>
                          <Stack screenOptions={{ headerShown: false }}>
                            <Stack.Screen
                              name="player"
                              // Android's own sheet, as high as the screen. Swiping down closes it, once its
                              // content is scrolled to the top.
                              options={{
                                presentation: "formSheet",
                                sheetAllowedDetents: [1],
                                sheetShouldOverflowTopInset: true,
                                sheetCornerRadius: 0,
                              }}
                            />
                          </Stack>
                          <StartInPlayer />
                        </PlayerLight>
                      </SearchContext.Provider>
                    </HomeContext.Provider>
                  </CoreContext.Provider>
                </DownloadedLibrariesContext.Provider>
              </DownloadsContext.Provider>
            </LibrariesContext.Provider>
          </RefreshContext.Provider>
        </SourceContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}

/**
 * Opens the player when the app was started for it. Android gives a sheet that is there from the start no
 * height, so it opens once the screen below it is there.
 */
function StartInPlayer() {
  const router = useRouter();
  useEffect(() => {
    void Linking.getInitialURL().then((address) => {
      if (address && isPlayerLink(address)) router.push("/player");
    });
  }, [router]);
  return null;
}

/** Lights the player, open or collapsed, from the cover of what is played, or of the first thing it offers. */
function PlayerLight({ children }: { readonly children: ReactNode }) {
  const coverId = useListening((state) => playerCover(state)?.coverId);
  const library = useListening((state) => playerCover(state)?.library);
  const cover = useCoverSource(coverId, library);
  return <CoverLight cover={cover}>{children}</CoverLight>;
}
