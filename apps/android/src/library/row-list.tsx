import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { ReactElement, ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { useCoveredScroller } from "../shell/bar-heights.ts";
import { usePullToRefresh } from "../sources/pull-to-refresh.tsx";
import { useSteadyPlace } from "./use-steady-place.ts";

/**
 * How high a row is, in dp, with one line for its title and some smaller ones below it. A multiple of 8
 * is a whole number of pixels on every screen, and one that LegendList can keep exactly. Otherwise the
 * same row is a pixel higher in some places than in others. The list then moves all its rows for each new
 * one, and can't keep up with hard flicks.
 */
const rowHeight = (fontScale: number, smallLines: number, extra: number) =>
  Math.ceil((25 + extra + (24 + 19.6 * smallLines) * fontScale) / 8) * 8;

/** Rows below a header that scrolls with them. Only what is near the screen is drawn. */
export function RowList<Item extends { readonly id: string }>({
  items,
  keys,
  smallLines = 1,
  extraOf,
  header,
  isSearch = false,
  children,
}: {
  readonly items: ReadonlyArray<Item>;
  /** One for each row, where the same item can be in several. */
  readonly keys?: ReadonlyArray<string>;
  /** How many lines are below a title. */
  readonly smallLines?: number;
  /** What a row has beside its lines, in dp. */
  readonly extraOf?: (item: Item) => number;
  /** As wide as the screen. */
  readonly header: ReactElement;
  /** Its rows change with each letter that is typed, and then start at the top. */
  readonly isSearch?: boolean;
  readonly children: (item: Item, index: number) => ReactNode;
}) {
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  const pull = usePullToRefresh();
  const steady = useSteadyPlace(ref);
  const { fontScale } = useWindowDimensions();
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        {...pull}
        {...(isSearch ? {} : steady)}
        data={items}
        keyExtractor={({ id }, index) => keys?.[index] ?? id}
        recycleItems
        // Search has a text box in its header. A tap on a row counts at once, and scrolling makes room.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        estimatedItemSize={rowHeight(fontScale, smallLines, 0)}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: covered + 32 }}
        renderItem={({ item, index }) => (
          // At larger text sizes, longer titles wrap and make their row higher.
          <View
            className="px-gutter"
            style={{ minHeight: rowHeight(fontScale, smallLines, extraOf?.(item) ?? 0) }}
          >
            {children(item, index)}
          </View>
        )}
      />
    </View>
  );
}
