import { usePathname, useRouter } from "expo-router";
import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { ConnectScreen } from "../../sources/connect-screen.tsx";
import type { SourceKind } from "@soundfold/core";
import { useState } from "react";
import { useSource } from "../../sources/use-source.ts";
import { BottomBar } from "../../shell/bottom-bar.tsx";

const bottomBar = (props: BottomTabBarProps) => <BottomBar {...props} />;

// Every screen that has the bottom bar. A tab that isn't listed here draws nothing.
export default function TabsLayout() {
  const music = useSource("music");
  const spoken = useSource("books-and-shows");
  const [selection, select] = useState<SourceKind>();
  const kind =
    selection ??
    (music.state?.remembered || !spoken.state?.remembered ? "music" : "books-and-shows");
  const { connection, state } = kind === "music" ? music : spoken;
  const router = useRouter();
  const path = usePathname();
  const proof = process.env.EXPO_PUBLIC_NOTICES === "1" && path === "/notices";
  if (connection && !music.state?.source && !spoken.state?.source && !proof) {
    return (
      <ConnectScreen
        key={kind}
        kind={kind}
        connection={connection}
        remembered={state?.remembered}
        onConnected={() => router.replace("/")}
        chooseOther={() => select(kind === "music" ? "books-and-shows" : "music")}
      />
    );
  }
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={bottomBar}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="settings" />
      <Tabs.Screen name="notices" />
      <Tabs.Screen name="+not-found" />
    </Tabs>
  );
}
