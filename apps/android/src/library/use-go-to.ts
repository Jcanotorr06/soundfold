import { useLingui } from "@lingui/react/macro";
import { useRouter } from "expo-router";
import { createContext, useContext } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { useFilterParam, useRunningLibrary } from "./use-library.ts";

/** The artist whose own page this is, which its menus don't lead to. */
export const ArtistPageContext = createContext<string | undefined>(undefined);

/** The author whose own page this is. */
export const AuthorPageContext = createContext<string | undefined>(undefined);

/** The player is over the other screens, so it gives way to where its menus lead. */
type From = "library" | "player";

type Page = `/library/${"albums" | "artists" | "authors" | "books" | "shows"}/[id]`;

function useOpen(from: From) {
  const router = useRouter();
  const filter = useFilterParam();
  return (pathname: Page, id: string) => {
    const page = { pathname, params: { id, ...filter } };
    return from === "player" ? router.dismissTo(page) : router.push(page);
  };
}

export function useGoToAlbum(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  return (id: string): MenuItem => ({
    name: t`Go to album`,
    onPress: () => open("/library/albums/[id]", id),
  });
}

/** One for each artist that a Track or an album credits. */
export function useGoToArtist(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  const library = useRunningLibrary("music");
  const here = useContext(ArtistPageContext);
  return (artistIds: ReadonlyArray<string>): ReadonlyArray<MenuItem> => {
    const artists = library?.artistsOf(artistIds) ?? [];
    return artists
      .filter(({ id }) => id !== here)
      .map(({ id, title }) => ({
        name: artists.length === 1 ? t`Go to artist` : t`Go to ${title}`,
        onPress: () => open("/library/artists/[id]", id),
      }));
  };
}

export function useGoToBook(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  return (id: string): MenuItem => ({
    name: t`Go to Book`,
    onPress: () => open("/library/books/[id]", id),
  });
}

export function useGoToShow(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  return (id: string): MenuItem => ({
    name: t`Go to Show`,
    onPress: () => open("/library/shows/[id]", id),
  });
}

/** One for each author that a Book names. */
export function useGoToAuthor(from: From = "library") {
  const { t } = useLingui();
  const open = useOpen(from);
  const library = useRunningLibrary("books");
  const here = useContext(AuthorPageContext);
  return (names: ReadonlyArray<string>): ReadonlyArray<MenuItem> => {
    const authors = library?.authorsOf(names) ?? [];
    return authors
      .filter(({ id }) => id !== here)
      .map(({ id, title }) => ({
        name: authors.length === 1 ? t`Go to author` : t`Go to ${title}`,
        id,
        onPress: () => open("/library/authors/[id]", id),
      }));
  };
}
