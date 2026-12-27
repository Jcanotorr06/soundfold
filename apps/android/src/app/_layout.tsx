import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { CoverSource } from "@soundfold/design";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { CoverLight } from "../cover-light/cover-light.tsx";
import { PageCover } from "../cover-light/page-cover.ts";
import { MusicLibraryContext, useCover } from "../library/use-music-library.ts";
import { CoreContext, isPlaying, useCurrentTrack, useListening } from "../playback/use-player.ts";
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
            <CoreContext.Provider value={running.core}>
              <LitScreens />
            </CoreContext.Provider>
          </MusicLibraryContext.Provider>
        </SourceContext.Provider>
      </SafeAreaListener>
    </I18nProvider>
  );
}

/** Lights every screen from what is played, or else from the cover that the screen is about. */
function LitScreens() {
  const [pageCover, setPageCover] = useState<CoverSource>();
  const track = useCurrentTrack();
  const address = useCover(track?.coverId);
  const playing = useListening(isPlaying) ?? false;
  const cover =
    track?.coverId !== undefined && address !== undefined
      ? { id: track.coverId, address }
      : undefined;
  return (
    <CoverLight cover={track ? cover : pageCover} drifting={playing}>
      <PageCover value={setPageCover}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="player" options={{ animation: "slide_from_bottom" }} />
        </Stack>
      </PageCover>
    </CoverLight>
  );
}
