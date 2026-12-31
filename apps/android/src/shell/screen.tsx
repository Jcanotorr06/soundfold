import type { ReactNode } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";

import { Text } from "../components/text.tsx";
import { usePullToRefresh } from "../sources/pull-to-refresh.tsx";
import { useCoveredScroller } from "./bar-heights.ts";

/** The name of a screen, and a line about it. */
export function ScreenHeading({
  heading,
  intro,
}: {
  readonly heading: string;
  readonly intro?: string | undefined;
}) {
  return (
    <>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {heading}
      </Text>
      {intro !== undefined && (
        <Text className="mt-4 text-title text-muted-foreground">{intro}</Text>
      )}
    </>
  );
}

/** One screen above the bottom bar. */
export function Screen({
  heading,
  intro,
  onScroll,
  children,
}: {
  readonly heading?: string;
  readonly intro?: string;
  /** Hears how far down the screen has scrolled, in dp. */
  readonly onScroll?: (scrolled: number) => void;
  readonly children?: ReactNode;
}) {
  const { covered, ...scroller } = useCoveredScroller<ScrollViewInstance>();
  const pull = usePullToRefresh();
  return (
    <View className="flex-1 bg-background">
      <ScrollView
        {...scroller}
        {...pull}
        className="flex-1"
        onScroll={({ nativeEvent: { contentOffset } }) => onScroll?.(contentOffset.y)}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-gutter pt-safe-offset-16"
        contentContainerStyle={{ paddingBottom: covered + 64 }}
      >
        {heading !== undefined && <ScreenHeading heading={heading} intro={intro} />}
        {children}
      </ScrollView>
    </View>
  );
}
