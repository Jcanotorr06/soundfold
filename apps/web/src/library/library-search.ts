import {
  albumOrders,
  type AlbumOrder,
  libraryOrders,
  trackOrders,
  type TrackOrder,
} from "@soundfold/core";
import { useNavigate, useSearch } from "@tanstack/react-router";

export const libraryViews = ["albums", "artists", "tracks", "genres", "favourites"] as const;
export type LibraryView = (typeof libraryViews)[number];

const favouriteKinds = ["tracks", "albums", "artists"] as const;

export type Order = AlbumOrder | TrackOrder;

const ordersOf: Readonly<Record<LibraryView, ReadonlyArray<Order>>> = {
  albums: albumOrders,
  artists: libraryOrders,
  tracks: trackOrders,
  genres: libraryOrders,
  favourites: libraryOrders,
};

/** The one that the address asks for, if there is such a one. */
export const oneOf = <Value extends string>(values: ReadonlyArray<Value>, asked: unknown) =>
  values.find((value) => value === asked);

export interface LibrarySearch {
  readonly view?: LibraryView;
  /** Which Favourites are shown. */
  readonly list?: (typeof favouriteKinds)[number];
  readonly sort?: Order;
  /** The other way round, for the Tracks. */
  readonly reversed?: true;
}

/** What the address says about the library. It is there so that going back finds the same view and order. */
export function librarySearch(asked: Readonly<Record<string, unknown>>): LibrarySearch {
  const view = oneOf(libraryViews, asked["view"]) ?? "albums";
  const list = view === "favourites" ? oneOf(favouriteKinds, asked["list"]) : undefined;
  const sort = oneOf(ordersOf[view], asked["sort"]);
  return {
    ...(view === "albums" ? {} : { view }),
    ...(list === undefined || list === "tracks" ? {} : { list }),
    ...(sort === undefined || sort === "name" ? {} : { sort }),
    ...(view === "tracks" && asked["reversed"] === true ? { reversed: true } : {}),
  };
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
