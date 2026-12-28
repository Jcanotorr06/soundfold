import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { Track } from "@soundfold/core";
import type { ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

import { useCoveredScroller } from "../shell/bar-heights.ts";
import { TrackRow } from "./track-row.tsx";

/**
 * How high a row with one line for its title and one for its artist is, in dp. A multiple of 8 is a whole
 * number of pixels on every screen, and one that LegendList can keep exactly. Otherwise the same row is a
 * pixel higher in some places than in others. The list then moves all its rows for each new one, and
 * can't keep up with hard flicks.
 */
const rowHeight = (fontScale: number) => Math.ceil((25 + 43.6 * fontScale) / 8) * 8;

/** Tracks from many albums, below a header that scrolls with them. Only what is near the screen is drawn. */
export function TrackList({
  tracks,
  keys,
  header,
  onPlay,
}: {
  readonly tracks: ReadonlyArray<Track>;
  /** One for each row, where the same Track can be in several. */
  readonly keys?: ReadonlyArray<string>;
  /** As wide as the screen. */
  readonly header: ReactElement;
  readonly onPlay: (index: number) => void;
}) {
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  const minHeight = rowHeight(useWindowDimensions().fontScale);
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        data={tracks}
        keyExtractor={({ id }, index) => keys?.[index] ?? id}
        recycleItems
        estimatedItemSize={minHeight}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: covered + 32 }}
        renderItem={({ item, index }) => (
          // Longer titles wrap, and make their row higher.
          <View className="px-gutter" style={{ minHeight }}>
            <TrackRow track={item} showNumber={false} onPlay={() => onPlay(index)} />
          </View>
        )}
      />
    </View>
  );
}
