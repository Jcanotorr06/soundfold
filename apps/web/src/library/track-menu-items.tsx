import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { GoToArtistItems } from "./go-to-artist-items.tsx";

/** The menu of a Track, or of several that are selected. */
export function TrackMenuItems({
  tracks,
  isOnAlbum = false,
}: {
  readonly tracks: ReadonlyArray<Track>;
  /** Whether the menu is on the page of the Track's own album. */
  readonly isOnAlbum?: boolean;
}) {
  const { t } = useLingui();
  const [track, another] = tracks;
  return (
    <>
      <AddToQueueItems tracks={() => tracks} />
      {track && !another && (
        <>
          {!isOnAlbum && (
            <DropdownMenuItem
              render={<Link to="/library/albums/$albumId" params={{ albumId: track.albumId }} />}
            >
              {t`Go to album`}
            </DropdownMenuItem>
          )}
          <GoToArtistItems artistIds={track.artistIds} />
        </>
      )}
    </>
  );
}
