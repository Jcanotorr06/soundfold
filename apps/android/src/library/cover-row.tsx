import { type ReactNode, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Text } from "../components/text.tsx";

/** How wide a cover in the row is at the standard text size. */
const TILE = 128;
/** How many covers are drawn at first, and how many more each time that the end comes near. */
const AT_ONCE = 20;

/** Covers side by side, in a row that scrolls. Without any, there is no row. */
export function CoverRow<Item>({
  name,
  items,
  idOf,
  className = "mb-8",
  children,
}: {
  readonly name: string;
  readonly items: ReadonlyArray<Item>;
  readonly idOf: (item: Item) => string;
  readonly className?: string;
  readonly children: (item: Item) => ReactNode;
}) {
  const { fontScale, width } = useWindowDimensions();
  const [drawn, setDrawn] = useState(AT_ONCE);
  if (items.length === 0) return null;
  return (
    <View className={className}>
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {name}
      </Text>
      {/* It scrolls to the edges of the screen. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-gutter mt-4"
        contentContainerClassName="gap-4 px-gutter"
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          const ahead = contentSize.width - layoutMeasurement.width - contentOffset.x;
          if (ahead < layoutMeasurement.width && drawn < items.length) setDrawn(drawn + AT_ONCE);
        }}
      >
        {items.slice(0, drawn).map((item) => (
          <View key={idOf(item)} style={{ width: Math.min(TILE * fontScale, width * 0.6) }}>
            {children(item)}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
