import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { Album } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useCoveredScroller } from "../shell/bar-heights.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useMusicLibrary } from "./use-music-library.ts";

const GUTTER = 24;
const GAP = 16;
/** The narrowest column at the standard text size. */
const COLUMN = 152;

/** Albums side by side, below a header that scrolls with them. Only what is near the screen is drawn. */
export function AlbumGrid({
  albums,
  header,
}: {
  readonly albums: ReadonlyArray<Album>;
  readonly header: ReactElement;
}) {
  const { width, fontScale } = useWindowDimensions();
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  const room = width - 2 * GUTTER;
  const columns = Math.max(1, Math.floor((room + GAP) / (COLUMN * fontScale + GAP)));
  const column = (room - GAP * (columns - 1)) / columns;
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        // A list can't change its number of columns.
        key={columns}
        data={albums}
        numColumns={columns}
        recycleItems
        keyExtractor={({ id }) => id}
        // A cover, and about three lines of text.
        estimatedItemSize={column + 80 * fontScale + 32}
        ListHeaderComponent={<View style={{ paddingHorizontal: GAP / 2 }}>{header}</View>}
        contentContainerStyle={{ paddingHorizontal: GUTTER - GAP / 2, paddingBottom: covered + 32 }}
        // Each album brings half of the gap beside it.
        renderItem={({ item }) => (
          <View className="pb-8" style={{ paddingHorizontal: GAP / 2 }}>
            <AlbumLink album={item} />
            <View className="absolute end-4 top-2 rounded-full bg-background">
              <FavouriteButton kind="album" id={item.id} title={item.title} />
            </View>
          </View>
        )}
      />
    </View>
  );
}

export function AlbumLink({ album: { id, title, artist, coverId } }: { readonly album: Album }) {
  const router = useRouter();
  const library = useMusicLibrary((running) => running);
  const addToQueue = useAddToQueue();
  const tracks = () => library?.album(id)?.tracks ?? [];
  return (
    <WithMenu name={title} items={addToQueue(tracks)} className="relative" belowCover>
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={artist ? `${title}, ${artist}` : title}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/albums/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={coverId} />
          <Text className="mt-3 pe-9 text-body text-foreground">{title}</Text>
          <Text className="pe-9 text-caption text-muted-foreground">{artist}</Text>
        </Pressable>
      )}
    </WithMenu>
  );
}
