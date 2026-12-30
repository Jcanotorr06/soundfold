import {
  albumOrders,
  type AlbumOrder,
  type EpisodeOrder,
  episodeOrders,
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
type LibraryView = (typeof libraryViews)[number];

export const bookViews = ["all", "authors", "series", "collections"] as const;
type BookView = (typeof bookViews)[number];

export const showViews = ["shows", "new-episodes", "up-next"] as const;
type ShowView = (typeof showViews)[number];

const favouriteKinds = ["tracks", "albums", "artists"] as const;

export type Order = AlbumOrder | PlaylistOrder | EpisodeOrder;
/** The first one is the usual one. */
export type Orders = readonly [Order, ...ReadonlyArray<Order>];
export type AnyView = LibraryView | BookView | ShowView;

const ordersOf: Readonly<Record<Exclude<AnyView, "up-next">, Orders>> = {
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
  shows: libraryOrders,
  "new-episodes": episodeOrders,
};

/** The one that the address asks for, if there is such a one. */
export const oneOf = <Value extends string>(values: ReadonlyArray<Value>, asked: unknown) =>
  values.find((value) => value === asked);

export interface LibrarySearch {
  /** Missing until the page puts it there, and where there is only one. */
  readonly medium?: Medium;
  /** Missing for the first view of a library. */
  readonly view?: AnyView;
  /** Which Favourites are shown. */
  readonly list?: (typeof favouriteKinds)[number];
  readonly sort?: Order;
  /** The other way round, for the Tracks. */
  readonly reversed?: true;
}

const firstViews = new Set<AnyView>([libraryViews[0], bookViews[0], showViews[0]]);

/** What the address says about the library. It is there so that going back finds the same view and order. */
export function librarySearch(asked: Readonly<Record<string, unknown>>): LibrarySearch {
  const view = oneOf([...libraryViews, ...bookViews, ...showViews], asked["view"]) ?? "albums";
  const medium = oneOf(mediums, asked["medium"]);
  const list = view === "favourites" ? oneOf(favouriteKinds, asked["list"]) : undefined;
  const orders = view === "up-next" ? undefined : ordersOf[view];
  const sort = orders && oneOf(orders, asked["sort"]);
  return {
    ...(medium === undefined ? {} : { medium }),
    ...(firstViews.has(view) ? {} : { view }),
    ...(list === undefined || list === "tracks" ? {} : { list }),
    ...(sort === undefined || sort === orders?.[0] ? {} : { sort }),
    ...(view === "tracks" && asked["reversed"] === true ? { reversed: true } : {}),
  };
}

export interface ShowSearch {
  /** Only the Episodes that aren't finished. */
  readonly unfinished?: true;
}

export const showSearch = (asked: Readonly<Record<string, unknown>>): ShowSearch =>
  asked["unfinished"] === true ? { unfinished: true } : {};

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
