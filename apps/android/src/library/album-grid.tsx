import type { Album } from "@soundfold/core";
import { kindText } from "@soundfold/text";
import { useRouter } from "expo-router";
import type { ComponentProps, ReactElement } from "react";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Name } from "../components/text.tsx";
import { useDownloadMenu } from "../downloads/use-downloads.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import { CoverCorner, CoverGrid } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToArtist } from "./use-go-to.ts";
import { useFilterParam, useRunningLibrary, useShownLibrary } from "./use-library.ts";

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

/** What the menu of an album holds, once it opens. */
export function useAlbumMenu() {
  const library = useRunningLibrary("music");
  const shown = useShownLibrary("music", (running) => running);
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const goToArtist = useGoToArtist();
  const download = useDownloadMenu();
  return ({ id, artistIds }: Album) => {
    const tracks = () => shown?.album(id)?.tracks ?? [];
    return [
      ...addToQueue(tracks),
      ...addToPlaylist(tracks),
      ...goToArtist(artistIds),
      // The whole album, also where only a part of it is shown.
      ...download({ kind: "album", id }, () => library?.album(id)?.tracks ?? []),
    ];
  };
}

export function AlbumLink({
  album,
  isMixed = false,
}: {
  readonly album: Album;
  /** Among other Mediums, it says that it is an album. */
  readonly isMixed?: boolean;
}) {
  const { id, title, artist, coverId } = album;
  const router = useRouter();
  const filter = useFilterParam();
  const menu = useAlbumMenu();
  const by = isMixed ? kindText("album", artist) : artist;
  return (
    <WithMenu name={title} items={() => menu(album)} className="relative" belowCover>
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={by ? `${title}, ${by}` : title}
          className="active:opacity-80"
          onPress={() =>
            router.push({ pathname: "/library/albums/[id]", params: { id, ...filter } })
          }
          onLongPress={openMenu}
        >
          <LibraryCover coverId={coverId} />
          <Name className="mt-3 pe-9 text-body text-foreground">{title}</Name>
          {isMixed ? (
            <KindLine kind="album" more={artist} belowCover />
          ) : (
            <Name className="text-caption text-muted-foreground">{by}</Name>
          )}
        </Pressable>
      )}
    </WithMenu>
  );
}
