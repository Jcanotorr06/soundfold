import { useLingui } from "@lingui/react/macro";
import { Link, useParams } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useMusicLibrary } from "./use-music-library.ts";

/** One for each artist that a Track or an album credits, except on that artist's own page. */
export function GoToArtistItems({ artistIds }: { readonly artistIds: ReadonlyArray<string> }) {
  const { t } = useLingui();
  const { artistId: here } = useParams({ strict: false });
  const artists = useMusicLibrary((library) => library.artistsOf(artistIds)) ?? [];
  return artists
    .filter(({ id }) => id !== here)
    .map(({ id, title }) => (
      <DropdownMenuItem
        key={id}
        render={<Link to="/library/artists/$artistId" params={{ artistId: id }} />}
      >
        {artists.length === 1 ? t`Go to artist` : t`Go to ${title}`}
      </DropdownMenuItem>
    ));
}
