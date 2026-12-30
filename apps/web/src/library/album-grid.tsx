import type { Album } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { GoToArtistItems } from "./go-to-artist-items.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** Albums side by side, on a page of their own or on that of an artist or a genre. */
export function AlbumGrid({ albums }: { readonly albums: ReadonlyArray<Album> }) {
  return <CoverGrid items={albums}>{(album) => <AlbumTile album={album} />}</CoverGrid>;
}

export function AlbumTile({
  album: { id, title, artist, artistIds, coverId },
  caption,
}: {
  readonly album: Album;
  /** What it says instead of only its artist. */
  readonly caption?: ReactNode;
}) {
  const library = useMusicLibrary((running) => running);
  const tracks = () => library?.album(id)?.tracks ?? [];
  return (
    <WithMenu
      name={title}
      className="relative"
      // Beside the text. The margin is as large as the item is wide, and so is the cover.
      buttonClassName="absolute -end-3 top-1 mt-[100%]"
      items={
        <>
          <AddToQueueItems tracks={tracks} />
          <AddToPlaylistItem tracks={tracks} />
          <GoToArtistItems artistIds={artistIds} />
        </>
      }
    >
      <Link to="/library/albums/$albumId" params={{ albumId: id }} className={tileClassName}>
        <LibraryCover coverId={coverId} />
        <span className="mt-3 block pe-8 text-body">{title}</span>
        <span className="block pe-8 text-caption text-muted-foreground">{caption ?? artist}</span>
      </Link>
      <div className="absolute end-2 top-2 rounded-full bg-background">
        <FavouriteButton kind="album" id={id} title={title} />
      </div>
    </WithMenu>
  );
}
