import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { Track } from "@soundfold/core";
import type { ReactElement } from "react";
import { View } from "react-native";

import { useCoveredScroller } from "../shell/bar-heights.ts";
import { TrackRow } from "./track-row.tsx";

/** Tracks from many albums, below a header that scrolls with them. Only what is near the screen is drawn. */
export function TrackList({
  tracks,
  header,
  onPlay,
}: {
  readonly tracks: ReadonlyArray<Track>;
  /** As wide as the screen. */
  readonly header: ReactElement;
  readonly onPlay: (index: number) => void;
}) {
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        data={tracks}
        keyExtractor={({ id }) => id}
        recycleItems
        // A title, and the artist below it.
        estimatedItemSize={69}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: covered + 32 }}
        renderItem={({ item, index }) => (
          <View className="px-gutter">
            <TrackRow track={item} showNumber={false} onPlay={() => onPlay(index)} />
          </View>
        )}
      />
    </View>
  );
}
