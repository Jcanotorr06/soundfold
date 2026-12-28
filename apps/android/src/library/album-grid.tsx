import type { Album } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { CoverCorner, CoverGrid } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToArtist } from "./use-go-to.ts";
import { useMusicLibrary } from "./use-music-library.ts";

/** Albums side by side, on a screen of their own or on that of an artist or a genre. */
export function AlbumGrid({
  albums,
  header,
}: {
  readonly albums: ReadonlyArray<Album>;
  readonly header: ReactElement;
}) {
  return (
    <CoverGrid items={albums} header={header}>
      {(album) => (
        <>
          <AlbumLink album={album} />
          <CoverCorner>
            <FavouriteButton kind="album" id={album.id} title={album.title} />
          </CoverCorner>
        </>
      )}
    </CoverGrid>
  );
}

export function AlbumLink({
  album: { id, title, artist, artistIds, coverId },
}: {
  readonly album: Album;
}) {
  const router = useRouter();
  const library = useMusicLibrary((running) => running);
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const goToArtist = useGoToArtist();
  const tracks = () => library?.album(id)?.tracks ?? [];
  return (
    <WithMenu
      name={title}
      items={() => [...addToQueue(tracks), ...addToPlaylist(tracks), ...goToArtist(artistIds)]}
      className="relative"
      belowCover
    >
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
