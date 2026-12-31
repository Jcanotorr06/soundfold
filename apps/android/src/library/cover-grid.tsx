import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { ReactElement, ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { useCoveredScroller } from "../shell/bar-heights.ts";
import { usePullToRefresh } from "../sources/pull-to-refresh.tsx";
import { useSteadyPlace } from "./use-steady-place.ts";

const GUTTER = 24;
const GAP = 16;
/** The narrowest column at the standard text size. */
const COLUMN = 152;

/** Covers side by side, below a header that scrolls with them. Only what is near the screen is drawn. */
export function CoverGrid<Item extends { readonly id: string }>({
  items,
  header,
  children,
}: {
  readonly items: ReadonlyArray<Item>;
  /** As wide as the screen. */
  readonly header: ReactElement;
  readonly children: (item: Item) => ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  const pull = usePullToRefresh();
  const steady = useSteadyPlace(ref);
  const room = width - 2 * GUTTER;
  const columns = Math.max(1, Math.floor((room + GAP) / (COLUMN * fontScale + GAP)));
  const column = (room - GAP * (columns - 1)) / columns;
  // Each cover brings half of the gap beside it.
  const inset = GUTTER - GAP / 2;
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        {...pull}
        {...steady}
        // A list can't change its number of columns.
        key={columns}
        data={items}
        numColumns={columns}
        recycleItems
        keyExtractor={({ id }) => id}
        // A cover, and about three lines of text.
        estimatedItemSize={column + 80 * fontScale + 32}
        ListHeaderComponent={<View style={{ marginHorizontal: -inset }}>{header}</View>}
        contentContainerStyle={{ paddingHorizontal: inset, paddingBottom: covered + 32 }}
        renderItem={({ item }) => (
          <View className="pb-8" style={{ paddingHorizontal: GAP / 2 }}>
            <View>{children(item)}</View>
          </View>
        )}
      />
    </View>
  );
}

/** A round button in the corner of a cover. */
export const CoverCorner = ({ children }: { readonly children: ReactNode }) => (
  <View className="absolute end-2 top-2 rounded-full bg-background">{children}</View>
);
