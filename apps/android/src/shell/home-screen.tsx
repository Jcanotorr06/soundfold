import { useLingui } from "@lingui/react/macro";
import { connectedMediums, hasLines } from "@soundfold/core";
import { mediumHeading } from "@soundfold/text";
import { useRouter } from "expo-router";
import { type ReactNode, useContext, useRef } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { useListening } from "../playback/use-player.ts";
import { PullToRefresh } from "../sources/pull-to-refresh.tsx";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { BarHeightsContext } from "./bar-heights.ts";
import { HomeSections } from "./home-sections.tsx";
import { ListeningLines } from "./listening-lines.tsx";
import { Screen } from "./screen.tsx";

export const HomeScreen = () => (
  <PullToRefresh>
    <Home />
  </PullToRefresh>
);

function Home() {
  const isListening = useListening(hasLines) ?? false;
  const isLooking = useListening((state) => state.isLooking) ?? true;
  const { setPastLines } = useContext(BarHeightsContext);
  /** Where the three lines end, and how far the screen has scrolled. */
  const end = useRef(0);
  const scrolled = useRef(0);
  const tell = () => setPastLines(scrolled.current >= end.current);
  const rest = (
    <>
      <SourceLibraryStatus kind="music" onHome />
      <SourceLibraryStatus kind="books-and-shows" onHome />
      <HomeSections />
    </>
  );
  // Empty for a moment at the start, so that a welcome doesn't flash.
  if (!isListening) return isLooking ? <Screen /> : <Welcome>{rest}</Welcome>;
  return (
    <Screen
      onScroll={(top) => {
        scrolled.current = top;
        tell();
      }}
    >
      <View
        onLayout={({ nativeEvent: { layout } }) => {
          end.current = layout.y + layout.height;
          tell();
        }}
      >
        <ListeningLines />
      </View>
      <SettingsButton />
      {rest}
    </Screen>
  );
}

/** In the corner above everything else, because the bottom bar has no room for it. */
function SettingsButton() {
  const { t } = useLingui();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t`Settings`}
      onPress={() => router.navigate("/settings")}
      className="absolute end-3 top-safe-offset-2 size-12 items-center justify-center rounded-full active:bg-secondary"
    >
      <Icon name="gearSix" />
    </Pressable>
  );
}

/** Before anything has been played. */
function Welcome({ children }: { readonly children: ReactNode }) {
  const { t } = useLingui();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  return (
    <Screen
      heading={t`Welcome to Soundfold`}
      intro={t`One place to listen to everything on your own servers.`}
    >
      <View className="mt-section flex-row flex-wrap gap-x-8 gap-y-2">
        {connectedMediums(music.state, spoken.state).map((medium) => (
          <Text key={medium} className="text-2xl text-foreground">
            {mediumHeading(medium)}
          </Text>
        ))}
      </View>
      <SettingsButton />
      {children}
    </Screen>
  );
}
