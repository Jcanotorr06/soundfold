import { useLingui } from "@lingui/react/macro";
import { useRouter } from "expo-router";
import { createContext, useContext } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { MusicLibraryContext } from "./use-music-library.ts";

/** The artist whose own page this is, which its menus don't lead to. */
export const ArtistPageContext = createContext<string | undefined>(undefined);

/** One for each artist that a Track or an album credits. */
export function useGoToArtist() {
  const { t } = useLingui();
  const router = useRouter();
  const library = useContext(MusicLibraryContext);
  const here = useContext(ArtistPageContext);
  return (artistIds: ReadonlyArray<string>): ReadonlyArray<MenuItem> => {
    const artists = library?.artistsOf(artistIds) ?? [];
    return artists
      .filter(({ id }) => id !== here)
      .map(({ id, title }) => ({
        name: artists.length === 1 ? t`Go to artist` : t`Go to ${title}`,
        onPress: () => router.push({ pathname: "/library/artists/[id]", params: { id } }),
      }));
  };
}
