import type { Album } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { CoverCorner, CoverGrid, tileClassName } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { GoToArtistItems } from "./go-to-artist-items.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** Albums side by side, on a page of their own or on that of an artist or a genre. */
export function AlbumGrid({ albums }: { readonly albums: ReadonlyArray<Album> }) {
  return <CoverGrid items={albums}>{(album) => <AlbumTile album={album} />}</CoverGrid>;
}

export function AlbumMenuItems({ album: { id, artistIds } }: { readonly album: Album }) {
  const library = useMusicLibrary((running) => running);
  const tracks = () => library?.album(id)?.tracks ?? [];
  return (
    <>
      <AddToQueueItems tracks={tracks} />
      <AddToPlaylistItem tracks={tracks} />
      <GoToArtistItems artistIds={artistIds} />
    </>
  );
}

export function AlbumTile({
  album,
  caption,
}: {
  readonly album: Album;
  /** What it says instead of only its artist. */
  readonly caption?: ReactNode;
}) {
  const { id, title, artist, coverId } = album;
  return (
    <WithMenu name={title} className="relative" belowCover items={<AlbumMenuItems album={album} />}>
      <Link to="/library/albums/$albumId" params={{ albumId: id }} className={tileClassName}>
        <LibraryCover coverId={coverId} />
        <span className="mt-3 block pe-8 text-body">{title}</span>
        <span className="block pe-8 text-caption text-muted-foreground">{caption ?? artist}</span>
      </Link>
      <CoverCorner>
        <FavouriteButton kind="album" id={id} title={title} />
      </CoverCorner>
    </WithMenu>
  );
}
