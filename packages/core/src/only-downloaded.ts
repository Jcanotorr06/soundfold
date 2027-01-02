import * as Effect from "effect/Effect";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { RunningDownloads } from "./downloads.ts";
import type { Kept, OnDevice } from "./library-views.ts";
import type { LibraryState } from "./library-copy.ts";
import type { Album, LibraryName, Show, Track } from "./sources.ts";

// What the views of a library are made from when they show only what is Downloaded.
// docs/screens.md#only-what-is-downloaded

export type DownloadedIds = Pick<RunningDownloads, "downloadedIds" | "subscribe">;

/** Those of some items that are Downloaded. */
export const onlyDownloadedItems = <Item extends { readonly id: string }>(
  kept: Pick<Kept<Item>, "get">,
  ids: () => ReadonlySet<string>,
): Kept<Item> => ({
  // There are far fewer of them than there are items.
  all: () => Array.from(ids()).flatMap((id) => kept.get(id) ?? []),
  get: (id) => (ids().has(id) ? kept.get(id) : undefined),
});

/** The Downloaded Tracks, with the albums, artists and playlists that have some of them. */
export function onlyDownloadedMusic(
  {
    albums,
    tracks,
    artists,
  }: {
    readonly albums: Kept<Album>;
    readonly tracks: Kept<Track>;
    readonly artists: Kept<LibraryName>;
  },
  onDevice: OnDevice,
  trackIds: () => ReadonlySet<string>,
) {
  let albumIds: ReadonlySet<string> | undefined;
  let artistIds: ReadonlySet<string> | undefined;
  const ownTracks = onlyDownloadedItems(tracks, trackIds);
  const ownAlbums = onlyDownloadedItems(
    albums,
    () => (albumIds ??= new Set(ownTracks.all().map(({ albumId }) => albumId))),
  );
  const ownArtists = onlyDownloadedItems(
    artists,
    () =>
      (artistIds ??= new Set(
        [...ownAlbums.all(), ...ownTracks.all()].flatMap((item) => item.artistIds),
      )),
  );
  return {
    tracks: ownTracks,
    albums: ownAlbums,
    // The names of the others still say who made something.
    artists: { all: ownArtists.all, get: artists.get },
    onDevice: {
      ...onDevice,
      playlists: () =>
        onDevice.playlists()?.filter((playlist) => playlist.trackIds.some(ownTracks.get)),
    },
    /** Call this when the library or the Downloads change. */
    forget: () => {
      albumIds = undefined;
      artistIds = undefined;
    },
  };
}

/** The Shows with a Downloaded Episode, each with only those. */
export function onlyDownloadedShows(
  shows: Kept<Show>,
  episodeIds: () => ReadonlySet<string>,
): Kept<Show> & { readonly forget: () => void } {
  let known: ReadonlyMap<string, Show> | undefined;
  const all = () =>
    (known ??= new Map(
      shows.all().flatMap((show) => {
        const episodes = show.episodes.filter(({ id }) => episodeIds().has(id));
        return episodes.length === 0 ? [] : [[show.id, { ...show, episodes }] as const];
      }),
    ));
  return {
    all: () => Array.from(all().values()),
    get: (id) => all().get(id),
    /** Call this when the library or the Downloads change. */
    forget: () => {
      known = undefined;
    },
  };
}

/**
 * Groups with only what is Downloaded of them, in the order of the whole ones. What isn't Downloaded also
 * says when a group was last played or added to.
 */
export function inWholeOrder<Order, Item extends { readonly id: string }>(
  whole: (order: Order) => ReadonlyArray<{ readonly id: string }> | undefined,
  /** Those to list. It is the same list until one of them changes. */
  only: () => ReadonlyArray<Item> | undefined,
) {
  const noItems: ReadonlyArray<Item> = [];
  const known = new Map<
    Order,
    { readonly all: unknown; readonly some: unknown; readonly list: ReadonlyArray<Item> }
  >();
  return (order: Order): ReadonlyArray<Item> => {
    const [all, some] = [whole(order), only()];
    if (!all || !some) return noItems;
    const before = known.get(order);
    if (before && before.all === all && before.some === some) return before.list;
    const byId = new Map(some.map((item) => [item.id, item]));
    const list = all.flatMap(({ id }) => byId.get(id) ?? []);
    known.set(order, { all, some, list });
    return list;
  };
}

/**
 * The state of a library for views of only what is Downloaded. It also changes when something has arrived
 * on the device or left it, but not with how far a Download is. `forget` runs before anyone hears of it.
 */
export const followDownloaded = Effect.fnUntraced(function* (
  library: Pick<StoreApi<LibraryState>, "getState" | "subscribe">,
  downloads: DownloadedIds,
  kind: Parameters<DownloadedIds["downloadedIds"]>[0],
  forget: () => void,
  /** Left out where the library itself says what its changes make those views forget. */
  forgetWithLibrary: () => void = forget,
) {
  const store = createStore<LibraryState>(() => library.getState());
  let ids = downloads.downloadedIds(kind);
  let changes = 0;
  const changed = (forgetFirst: () => void) => {
    forgetFirst();
    changes += 1;
    store.setState({ ...library.getState(), version: changes });
  };
  yield* Effect.acquireRelease(
    Effect.sync(() => [
      library.subscribe(() => changed(forgetWithLibrary)),
      downloads.subscribe(() => {
        const now = downloads.downloadedIds(kind);
        if (now === ids) return;
        ids = now;
        changed(forget);
      }),
    ]),
    (stops) => Effect.sync(() => stops.forEach((stop) => stop())),
  );
  return { getState: store.getState, subscribe: store.subscribe };
});
