import { useLingui } from "@lingui/react/macro";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { NowPlaying } from "../playback/now-playing.tsx";
import { NoticeStrip } from "./notice-strip.tsx";

/** The navigation, with what is played and the strip for notices above it. */
export function BottomBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { t } = useLingui();
  // The other screens have no tab of their own, such as Settings.
  const names = new Map([
    ["index", t`Home`],
    ["library", t`Library`],
    ["search", t`Search`],
  ]);
  return (
    <View className="bg-background">
      <NoticeStrip />
      <NowPlaying />
      <View
        accessibilityRole="tablist"
        className="flex-row flex-wrap justify-center gap-x-6 border-t border-border px-gutter pb-safe"
      >
        {state.routes.map(({ key, name }, index) => {
          const label = names.get(name);
          if (label === undefined) return null;
          const selected = index === state.index;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              className={`min-h-14 min-w-12 items-center justify-center border-y-2 border-t-transparent px-2 ${selected ? "border-b-primary" : "border-b-transparent"}`}
              onPress={() => {
                // The library hears this, and leaves an album for its list.
                emitter.emit({ type: "tabPress", target: key, canPreventDefault: true });
                if (!selected) navigateToTab(key);
              }}
            >
              <Text className={`text-body text-foreground ${selected ? "font-bold" : ""}`}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
