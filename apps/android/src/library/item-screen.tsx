import type { ReactNode } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";

import { useCoveredScroller } from "../shell/bar-heights.ts";
import { type ItemHeaderProps, ItemHeader } from "./item-header.tsx";

/** The page of one item, such as an album, with what is in it below its header. */
export function ItemScreen({
  children,
  ...item
}: ItemHeaderProps & { readonly children: ReactNode }) {
  const { covered, ...scroller } = useCoveredScroller<ScrollViewInstance>();
  return (
    <View className="flex-1 bg-background">
      <ScrollView
        {...scroller}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: covered + 64 }}
      >
        <ItemHeader {...item} />
        <View className="px-gutter">{children}</View>
      </ScrollView>
    </View>
  );
}
