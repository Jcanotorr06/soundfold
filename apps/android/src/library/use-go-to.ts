import { useLingui } from "@lingui/react/macro";
import { type Href, useRouter } from "expo-router";
import { createContext, useContext } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { MusicLibraryContext } from "./use-music-library.ts";

/** The artist whose own page this is, which its menus don't lead to. */
export const ArtistPageContext = createContext<string | undefined>(undefined);

/** The player is over the other screens, so it gives way to where its menus lead. */
type From = "library" | "player";

function useOpen(from: From) {
  const router = useRouter();
  return (page: Href) => (from === "player" ? router.dismissTo(page) : router.push(page));
}

export function useGoToAlbum(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  return (id: string): MenuItem => ({
    name: t`Go to album`,
    onPress: () => open({ pathname: "/library/albums/[id]", params: { id } }),
  });
}

/** One for each artist that a Track or an album credits. */
export function useGoToArtist(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  const library = useContext(MusicLibraryContext);
  const here = useContext(ArtistPageContext);
  return (artistIds: ReadonlyArray<string>): ReadonlyArray<MenuItem> => {
    const artists = library?.artistsOf(artistIds) ?? [];
    return artists
      .filter(({ id }) => id !== here)
      .map(({ id, title }) => ({
        name: artists.length === 1 ? t`Go to artist` : t`Go to ${title}`,
        onPress: () => open({ pathname: "/library/artists/[id]", params: { id } }),
      }));
  };
}
