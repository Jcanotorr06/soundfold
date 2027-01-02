import { useLingui } from "@lingui/react/macro";
import { useIsFocused, usePathname, useRouter } from "expo-router";
import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { ConnectScreen } from "../../sources/connect-screen.tsx";
import { WelcomeScreen } from "../../sources/welcome-screen.tsx";
import { onlyRemembered, sourceCanOpenApp, type SourceKind } from "@soundfold/core";
import { useState } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { useScreenReader } from "../../device-settings.ts";
import { useSource } from "../../sources/use-source.ts";
import { BottomBar } from "../../shell/bottom-bar.tsx";
import { BarHeightsContext } from "../../shell/bar-heights.ts";

const bottomBar = (props: BottomTabBarProps) => <BottomBar {...props} />;

// Every screen that has the bottom bar. A tab that isn't listed here draws nothing.
export default function TabsLayout() {
  const { t } = useLingui();
  const music = useSource("music", sourceCanOpenApp);
  const spoken = useSource("books-and-shows", sourceCanOpenApp);
  const rememberedMusic = useSource("music", (status) => status?.remembered).state;
  const rememberedSpoken = useSource("books-and-shows", (status) => status?.remembered).state;
  /** Which Source the listener chose, or null once they went back to choose again. */
  const [selection, select] = useState<SourceKind | null>();
  const [navigation, setNavigation] = useState(0);
  const [covered, setCovered] = useState(0);
  const [isPastLines, setPastLines] = useState(false);
  // React Native doesn't tell what TalkBack moves to, so nothing could scroll that clear of the card.
  // With a screen reader, the screens end above the card instead.
  const endsAboveCard = useScreenReader();
  const background = String(useCSSVariable("--background"));
  // Android keeps these screens below the open player, to show them when it is swiped down. TalkBack would
  // go on into them.
  const isCovered = !useIsFocused();
  const router = useRouter();
  const path = usePathname();
  const proof = process.env.EXPO_PUBLIC_NOTICES === "1" && path === "/notices";
  if (music.connection && spoken.connection && !music.state && !spoken.state && !proof) {
    const kind =
      selection === undefined ? onlyRemembered(rememberedMusic, rememberedSpoken) : selection;
    if (!kind)
      return (
        <WelcomeScreen
          remembered={{ music: rememberedMusic, "books-and-shows": rememberedSpoken }}
          choose={select}
        />
      );
    return (
      <ConnectScreen
        key={kind}
        kind={kind}
        connection={kind === "music" ? music.connection : spoken.connection}
        remembered={kind === "music" ? rememberedMusic : rememberedSpoken}
        onConnected={() => {
          // For when no Source is left.
          select(undefined);
          router.replace("/");
        }}
        from={t`Sources`}
        back={() => select(null)}
      />
    );
  }
  return (
    <BarHeightsContext
      value={{
        covered: endsAboveCard ? 0 : covered,
        setCovered,
        setNavigation,
        isPastLines,
        setPastLines,
      }}
    >
      <View
        className="flex-1"
        importantForAccessibility={isCovered ? "no-hide-descendants" : "auto"}
      >
        <Tabs
          // The bar lies over the screens. They end where the navigation starts, and go on behind the rest.
          screenOptions={{
            headerShown: false,
            sceneStyle: {
              marginBottom: navigation,
              paddingBottom: endsAboveCard ? covered : 0,
              backgroundColor: background,
            },
          }}
          tabBar={bottomBar}
        >
          <Tabs.Screen name="index" />
          <Tabs.Screen name="(library)" />
          <Tabs.Screen name="(search)" />
          <Tabs.Screen name="(settings)" />
          <Tabs.Screen name="notices" />
          <Tabs.Screen name="+not-found" />
        </Tabs>
      </View>
    </BarHeightsContext>
  );
}
