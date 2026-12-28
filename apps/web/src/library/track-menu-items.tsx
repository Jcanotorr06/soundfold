import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { GoToArtistItems } from "./go-to-artist-items.tsx";

export function GoToAlbumItem({ albumId }: { readonly albumId: string }) {
  const { t } = useLingui();
  return (
    <DropdownMenuItem render={<Link to="/library/albums/$albumId" params={{ albumId }} />}>
      {t`Go to album`}
    </DropdownMenuItem>
  );
}

/** The menu of a Track, or of several that are selected. */
export function TrackMenuItems({
  tracks,
  isOnAlbum = false,
}: {
  readonly tracks: ReadonlyArray<Track>;
  /** Whether the menu is on the page of the Track's own album. */
  readonly isOnAlbum?: boolean;
}) {
  const [track, another] = tracks;
  return (
    <>
      <AddToQueueItems tracks={() => tracks} />
      <AddToPlaylistItem tracks={() => tracks} />
      {track && !another && (
        <>
          {!isOnAlbum && <GoToAlbumItem albumId={track.albumId} />}
          <GoToArtistItems artistIds={track.artistIds} />
        </>
      )}
    </>
  );
}
