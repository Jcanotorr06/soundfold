import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Text } from "../components/text.tsx";

/** How wide a cover in the row is at the standard text size. */
const TILE = 128;

/** What was begun, side by side at the top of its library. Without any, there is no row. */
export function UnfinishedRow<Item>({
  name,
  items,
  idOf,
  children,
}: {
  readonly name: string;
  readonly items: ReadonlyArray<Item>;
  readonly idOf: (item: Item) => string;
  readonly children: (item: Item) => ReactNode;
}) {
  const { fontScale, width } = useWindowDimensions();
  if (items.length === 0) return null;
  return (
    <View className="mb-8">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {name}
      </Text>
      {/* It scrolls to the edges of the screen. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-gutter mt-4"
        contentContainerClassName="gap-4 px-gutter"
      >
        {items.map((item) => (
          <View key={idOf(item)} style={{ width: Math.min(TILE * fontScale, width * 0.6) }}>
            {children(item)}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
