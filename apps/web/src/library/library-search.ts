import {
  albumOrders,
  type AlbumOrder,
  libraryOrders,
  type Medium,
  playlistOrders,
  type PlaylistOrder,
  trackOrders,
} from "@soundfold/core";
import { useNavigate, useSearch } from "@tanstack/react-router";

const mediums = ["music", "audiobook", "podcast"] as const satisfies ReadonlyArray<Medium>;

export const libraryViews = [
  "albums",
  "artists",
  "tracks",
  "playlists",
  "genres",
  "favourites",
] as const;
export type LibraryView = (typeof libraryViews)[number];

export const bookViews = ["all", "authors", "series", "collections"] as const;
export type BookView = (typeof bookViews)[number];

const favouriteKinds = ["tracks", "albums", "artists"] as const;

export type Order = AlbumOrder | PlaylistOrder;

const ordersOf: Readonly<Record<LibraryView | BookView, ReadonlyArray<Order>>> = {
  albums: albumOrders,
  artists: libraryOrders,
  tracks: trackOrders,
  playlists: libraryOrders,
  genres: libraryOrders,
  favourites: libraryOrders,
  all: libraryOrders,
  authors: libraryOrders,
  series: libraryOrders,
  collections: libraryOrders,
};

/** The one that the address asks for, if there is such a one. */
export const oneOf = <Value extends string>(values: ReadonlyArray<Value>, asked: unknown) =>
  values.find((value) => value === asked);

export interface LibrarySearch {
  /** Missing until the page puts it there, and where there is only one. */
  readonly medium?: Medium;
  /** Missing for the first view of a library. */
  readonly view?: LibraryView | BookView;
  /** Which Favourites are shown. */
  readonly list?: (typeof favouriteKinds)[number];
  readonly sort?: Order;
  /** The other way round, for the Tracks. */
  readonly reversed?: true;
}

/** What the address says about the library. It is there so that going back finds the same view and order. */
export function librarySearch(asked: Readonly<Record<string, unknown>>): LibrarySearch {
  const view = oneOf([...libraryViews, ...bookViews], asked["view"]) ?? "albums";
  const medium = oneOf(mediums, asked["medium"]);
  const list = view === "favourites" ? oneOf(favouriteKinds, asked["list"]) : undefined;
  const sort = oneOf(ordersOf[view], asked["sort"]);
  return {
    ...(medium === undefined ? {} : { medium }),
    ...(view === "albums" || view === "all" ? {} : { view }),
    ...(list === undefined || list === "tracks" ? {} : { list }),
    ...(sort === undefined || sort === "name" ? {} : { sort }),
    ...(view === "tracks" && asked["reversed"] === true ? { reversed: true } : {}),
  };
}

export interface PlaylistSearch {
  readonly sort?: PlaylistOrder;
  readonly reversed?: true;
}

/** What the address says about the order of a playlist's Tracks. */
export function playlistSearch(asked: Readonly<Record<string, unknown>>): PlaylistSearch {
  const sort = oneOf(playlistOrders, asked["sort"]);
  if (sort === undefined || sort === "playlist") return {};
  return { sort, ...(asked["reversed"] === true ? { reversed: true } : {}) };
}

export function useLibrarySearch() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/library" });
  const change = (changed: Readonly<Record<string, unknown>>) =>
    void navigate({
      to: "/library",
      search: librarySearch({ ...search, ...changed }),
      replace: true,
      resetScroll: false,
    });
  return [search, change] as const;
}
