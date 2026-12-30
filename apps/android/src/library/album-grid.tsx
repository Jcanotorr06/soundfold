import type { Album } from "@soundfold/core";
import { kindText } from "@soundfold/text";
import { useRouter } from "expo-router";
import type { ComponentProps, ReactElement } from "react";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { KindLine } from "../playback/medium-mark.tsx";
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
      {(album) => <AlbumTile album={album} />}
    </CoverGrid>
  );
}

/** An album with a heart in the corner of its cover. */
export const AlbumTile = (props: ComponentProps<typeof AlbumLink>) => (
  <>
    <AlbumLink {...props} />
    <CoverCorner>
      <FavouriteButton kind="album" id={props.album.id} title={props.album.title} />
    </CoverCorner>
  </>
);

export function AlbumLink({
  album: { id, title, artist, artistIds, coverId },
  isMixed = false,
}: {
  readonly album: Album;
  /** Among other Mediums, it says that it is an album. */
  readonly isMixed?: boolean;
}) {
  const router = useRouter();
  const library = useMusicLibrary((running) => running);
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const goToArtist = useGoToArtist();
  const by = isMixed ? kindText("album", artist) : artist;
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
          accessibilityLabel={by ? `${title}, ${by}` : title}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/albums/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={coverId} />
          <Text className="mt-3 pe-9 text-body text-foreground">{title}</Text>
          {isMixed ? (
            <KindLine kind="album" by={artist} className="pe-9" />
          ) : (
            <Text className="pe-9 text-caption text-muted-foreground">{by}</Text>
          )}
        </Pressable>
      )}
    </WithMenu>
  );
}
