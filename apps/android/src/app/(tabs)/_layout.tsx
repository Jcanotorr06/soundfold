import { usePathname, useRouter } from "expo-router";
import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { ConnectScreen } from "../../sources/connect-screen.tsx";
import { useMusicConnection } from "../../sources/use-music-connection.ts";
import { BottomBar } from "../../shell/bottom-bar.tsx";

const bottomBar = (props: BottomTabBarProps) => <BottomBar {...props} />;

// Every screen that has the bottom bar. A tab that isn't listed here draws nothing.
export default function TabsLayout() {
  const { connection, state } = useMusicConnection();
  const router = useRouter();
  const path = usePathname();
  const proof = process.env.EXPO_PUBLIC_NOTICES === "1" && path === "/notices";
  if (connection && !state?.source && !proof) {
    return (
      <ConnectScreen
        connection={connection}
        remembered={state?.remembered}
        openHome={() => router.replace("/")}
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
