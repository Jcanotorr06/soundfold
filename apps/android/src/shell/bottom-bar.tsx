import { useLingui } from "@lingui/react/macro";
import type { IconName } from "@soundfold/design";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useContext } from "react";
import { type LayoutChangeEvent, Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { PlayerBar } from "../playback/player-bar.tsx";
import { BarHeightsContext } from "./bar-heights.ts";
import { NoticeStrip } from "./notice-strip.tsx";

interface Tab {
  readonly label: string;
  readonly icon: IconName;
  readonly current: IconName;
}

const tellHeight =
  (tell: (height: number) => void) =>
  ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    tell(layout.height);

/**
 * The navigation, along the lower edge. What is played and the strip for notices float above it, with the
 * screen around them.
 */
export function BottomBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { t } = useLingui();
  const { setCovered, setNavigation, isPastLines } = useContext(BarHeightsContext);
  const isHome = state.routes[state.index]?.name === "index";
  // The other screens have no tab of their own, such as Settings.
  const tabs = new Map<string, Tab>([
    ["index", { label: t`Home`, icon: "house", current: "houseFill" }],
    ["(library)", { label: t`Library`, icon: "stack", current: "stackFill" }],
    ["(search)", { label: t`Search`, icon: "magnifyingGlass", current: "magnifyingGlassFill" }],
  ]);
  return (
    // A touch beside the card goes to the screen.
    <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
      <View pointerEvents="box-none" onLayout={tellHeight(setCovered)}>
        <NoticeStrip />
        {(!isHome || isPastLines) && <PlayerBar />}
      </View>
      <View
        accessibilityRole="tablist"
        className="flex-row border-t border-border bg-background pb-safe"
        onLayout={tellHeight(setNavigation)}
      >
        {state.routes.map(({ key, name }, index) => {
          const tab = tabs.get(name);
          if (!tab) return null;
          const { label, icon, current } = tab;
          const selected = index === state.index;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              className="min-h-14 flex-1 items-center justify-center px-1 py-1 active:bg-secondary"
              onPress={() => {
                // The library hears this, and leaves an album for its list.
                emitter.emit({ type: "tabPress", target: key, canPreventDefault: true });
                if (!selected) navigateToTab(key);
              }}
            >
              <Icon
                name={selected ? current : icon}
                color={selected ? "--primary" : "--muted-foreground"}
              />
              <Text
                className={`text-center text-caption ${selected ? "font-bold text-foreground" : "text-muted-foreground"}`}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
