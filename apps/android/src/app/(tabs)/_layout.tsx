import { useIsFocused, usePathname, useRouter } from "expo-router";
import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { ConnectScreen } from "../../sources/connect-screen.tsx";
import {
  firstSourceKind,
  otherSourceKind,
  sourceCanOpenApp,
  type SourceKind,
} from "@soundfold/core";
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
  const music = useSource("music", sourceCanOpenApp);
  const spoken = useSource("books-and-shows", sourceCanOpenApp);
  const rememberedMusic = useSource("music", (status) => status?.remembered).state;
  const rememberedSpoken = useSource("books-and-shows", (status) => status?.remembered).state;
  const [selection, select] = useState<SourceKind>();
  const kind = selection ?? firstSourceKind(rememberedMusic, rememberedSpoken);
  const { connection } = kind === "music" ? music : spoken;
  const remembered = kind === "music" ? rememberedMusic : rememberedSpoken;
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
  if (connection && !music.state && !spoken.state && !proof) {
    return (
      <ConnectScreen
        key={kind}
        kind={kind}
        connection={connection}
        remembered={remembered}
        onConnected={() => router.replace("/")}
        chooseOther={() => select(otherSourceKind(kind))}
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
          <Tabs.Screen name="settings" />
          <Tabs.Screen name="notices" />
          <Tabs.Screen name="+not-found" />
        </Tabs>
      </View>
    </BarHeightsContext>
  );
}
