import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { BottomBar } from "../../shell/bottom-bar.tsx";

const bottomBar = (props: BottomTabBarProps) => <BottomBar {...props} />;

// Every screen that has the bottom bar. A tab that isn't listed here draws nothing.
export default function TabsLayout() {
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
