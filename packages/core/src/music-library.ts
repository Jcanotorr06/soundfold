import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { makeCovers, type OpenCovers } from "./covers.ts";
import { startFavourites } from "./favourites.ts";
import type { Notice } from "./notices.ts";
import { findEmptied, hasEmptyLibrary, makeKeptItems } from "./kept-items.ts";
import { type LibraryState, makeLibraryCopy, readForHome } from "./library-copy.ts";
import { makeLibraryViews } from "./library-views.ts";
import { startMusicPlays } from "./music-plays.ts";
import { logOperation } from "./observability.ts";
import { startPlaylists } from "./playlists.ts";
import { makeLibraryChecks } from "./retrying.ts";
import {
  type DownloadedIds,
  followDownloaded,
  inWholeOrder,
  onlyDownloadedMusic,
} from "./only-downloaded.ts";
import { type FollowedSettings, makeServerLibraries } from "./server-libraries.ts";
import type { LibraryOrder } from "./sorting.ts";
import {
  accountChangesOf,
  type ReportLibraryProblem,
  type ReportSourceWork,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import {
  Album,
  LibraryName,
  Track,
  type MusicLibraryPart,
  type MusicPlaylistService,
  type MusicSourceService,
} from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

/** Tracks that an account's server no longer has. */
export type RemovedTracks = {
  readonly owner: SourceDetails;
  readonly trackIds: ReadonlySet<string>;
};

/** The server is looking for changed files, or did so while its library was being read. */
class ServerBusy extends Data.TaggedError("ServerBusy")<{}> {}

/**
 * The device's own copy of the music Library. It is held in memory, and storage only saves and loads
 * it. It starts by itself when the connection is signed in, and works without storage too.
 */
export const startMusicLibrary = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "readLibrary" | "readScan" | "resolveCover"> &
    Partial<
      Pick<
        MusicSourceService,
        | "readMusicForHome"
        | "readFavourites"
        | "setFavourite"
        | "reportPlay"
        | "readLastPlayedAt"
        | keyof MusicPlaylistService
      >
    >,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  device: {
    readonly storage: StorageService;
    readonly openCovers: OpenCovers;
    /** Which of the server's libraries this device doesn't list. */
    readonly settings?: FollowedSettings;
    readonly tell?: (notice: Notice) => Effect.Effect<void>;
    readonly clearNotice?: (cause: string) => Effect.Effect<void>;
    readonly reportPending?: ReportSourceWork;
    readonly reportProblem?: ReportLibraryProblem;
  },
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const store = createStore<LibraryState>(() => ({ version: 0, status: "opening", share: 0 }));

  const albums = makeKeptItems("music/albums", Schema.fromJsonString(Schema.Array(Album)));
  const tracks = makeKeptItems("music/tracks", Schema.fromJsonString(Schema.Array(Track)));
  const artists = makeKeptItems("music/artists", Schema.fromJsonString(Schema.Array(LibraryName)));
  const libraries = makeKeptItems(
    "music/libraries",
    Schema.fromJsonString(Schema.Array(LibraryName)),
  );
  // The libraries say what is listed, and then the albums come first, because the library opens on them.
  const copy = yield* makeLibraryCopy("music", storage, { libraries, albums, tracks, artists });
  const serverLibraries = makeServerLibraries("music", libraries, device.settings);

  const { readFavourites, setFavourite } = source;
  const favourites =
    readFavourites && setFavourite
      ? yield* startFavourites(
          { readFavourites, setFavourite },
          connection,
          device.storage,
          device.tell,
          device.reportPending,
        )
      : undefined;
  const { readPlaylists, readPlaylist, addPlaylistTracks } = source;
  const playlists =
    readPlaylists && readPlaylist && addPlaylistTracks
      ? yield* startPlaylists(
          { readPlaylists, readPlaylist, addPlaylistTracks },
          connection,
          device.storage,
          device.tell,
          device.clearNotice,
          device.reportPending,
        )
      : undefined;
  const covers = yield* makeCovers("music", source.resolveCover);

  const { reportPlay, readLastPlayedAt } = source;
  const plays =
    reportPlay && readLastPlayedAt
      ? yield* startMusicPlays(
          { reportPlay, readLastPlayedAt },
          connection,
          storage,
          () => {
            forget.plays();
            store.setState(({ version }) => ({ version: version + 1 }));
          },
          device.tell,
          device.clearNotice,
        )
      : undefined;
  const onDevice = {
    played: () => plays?.times() ?? { albums: new Map(), tracks: new Map() },
    favourites: () => favourites?.state.getState(),
    playlists: () => playlists?.state.getState().all,
  };
  const { forget, ...views } = makeLibraryViews(
    albums,
    tracks,
    artists,
    onDevice,
    serverLibraries.isHidden,
  );
  const everything = { libraries: true, albums: true, tracks: true, artists: true };
  const nothing = { libraries: false, albums: false, tracks: false, artists: false };

  function publish(
    changed: Readonly<Record<keyof typeof everything, boolean>>,
    status: LibraryState["status"] = copy.scannedAt() === undefined ? "loading" : "whole",
    share = 0,
  ) {
    if (changed.libraries) serverLibraries.forget();
    // Another library can change what is listed of everything.
    forget.items(changed.libraries ? everything : changed);
    store.setState(({ version }) => ({ version: version + 1, status, share }));
  }

  /** Keeps what arrived, and gives which kinds changed. */
  function put(part: MusicLibraryPart) {
    const changed = { ...nothing };
    for (const library of part.libraries ?? [])
      if (libraries.put(library)) changed.libraries = true;
    for (const album of part.albums) if (albums.put(album)) changed.albums = true;
    for (const track of part.tracks) if (tracks.put(track)) changed.tracks = true;
    for (const artist of part.artists) if (artists.put(artist)) changed.artists = true;
    return changed;
  }

  const removedTracks = yield* Queue.unbounded<RemovedTracks>();

  /** Whether this run has read everything once, even if a scan made it miss something. */
  let readOnce = false;

  /** Whether what Home needs has come for this account, so that trying again doesn't ask for it again. */
  let hasFirst = false;

  const check = Effect.fnUntraced(function* (isAsked: boolean) {
    if (source.readMusicForHome && copy.scannedAt() === undefined && !readOnce && !hasFirst)
      hasFirst = yield* readForHome("music", source.readMusicForHome, (part) => publish(put(part)));
    const before = yield* source.readScan;
    const scannedAt = copy.scannedAt();
    if (!isAsked && scannedAt !== undefined && scannedAt === before.finishedAt) return;
    // A scan moves things to other pages. There is no hurry once there is something to show.
    if (before.finishedAt === undefined && (readOnce || scannedAt !== undefined))
      return yield* new ServerBusy();

    const startedAt = yield* Clock.currentTimeMillis;
    const seen = {
      libraries: new Set<string>(),
      albums: new Set<string>(),
      tracks: new Set<string>(),
      artists: new Set<string>(),
    };
    const unreadable = new Set<string | undefined>();
    let saves = true;
    const merge = Effect.fnUntraced(function* (part: MusicLibraryPart) {
      for (const { id } of part.libraries ?? []) seen.libraries.add(id);
      for (const { id } of part.albums) seen.albums.add(id);
      for (const { id } of part.tracks) seen.tracks.add(id);
      for (const { id } of part.artists) seen.artists.add(id);
      for (const id of part.unreadable) unreadable.add(id);
      publish(put(part), undefined, Math.min(1, seen.tracks.size / Math.max(1, before.trackCount)));
      // When storage is full, trying again with ever more would only slow down the rest.
      if (saves) saves = Option.isSome(yield* Effect.option(copy.save));
    });
    yield* Stream.runForEach(source.readLibrary, merge);
    readOnce = true;

    const after = yield* source.readScan;
    if (before.finishedAt === undefined || after.finishedAt !== before.finishedAt)
      return yield* new ServerBusy();
    // An unreadable item keeps its last good copy. One without an ID could be any of them. And a
    // library that is suddenly empty is more likely a disk that isn't there.
    const gone = { ...nothing };
    if (seen.tracks.size > 0 && !unreadable.has(undefined)) {
      const present = (ids: ReadonlySet<string>, id: string) => ids.has(id) || unreadable.has(id);
      gone.libraries = libraries.keepOnly((id) => seen.libraries.has(id)).length > 0;
      const { emptied, stays } = findEmptied(tracks.all(), seen.libraries, (id) =>
        present(seen.tracks, id),
      );
      const keepOnly = <Item extends LibraryName>(
        kind: Pick<ReturnType<typeof makeKeptItems<Item>>, "keepOnly">,
        ids: ReadonlySet<string>,
      ) => kind.keepOnly((id, item) => present(ids, id) || stays(item));
      gone.albums = keepOnly(albums, seen.albums).length > 0;
      gone.artists = keepOnly(artists, seen.artists).length > 0;
      const trackIds = keepOnly(tracks, seen.tracks);
      gone.tracks = trackIds.length > 0;
      const { source: owner } = connection.getState();
      // Before the copy is saved, because another run wouldn't find them again.
      if (owner && gone.tracks)
        yield* Queue.offer(removedTracks, { owner, trackIds: new Set(trackIds) });
      copy.compare(startedAt, unreadable, emptied.size > 0);
    }
    copy.complete(before.finishedAt);
    yield* Effect.ignore(copy.save);
    publish(gone);
  });

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* covers.open(device.openCovers(owner));
    serverLibraries.open(owner.address);
    yield* copy.open(owner, () => publish(everything, "opening"));
    readOnce = false;
    hasFirst = false;
    publish({ ...everything, libraries: false, albums: false });
    return yield* checks.run(
      (isAsked) =>
        Effect.annotateLogs(logOperation("command.library.check", check(isAsked)), {
          source: "music",
        }),
      (error) => error instanceof ServerBusy || error.reason !== "sign-in-required",
      (error) =>
        device.reportProblem?.(
          owner,
          "music",
          error instanceof ServerBusy ? undefined : error?.reason,
        ),
    );
  });

  const checks = yield* makeLibraryChecks;
  const leave = Effect.sync(() => {
    copy.forget();
    covers.forget();
    publish(everything, "opening");
  });
  yield* accountChangesOf(connection).pipe(
    Stream.switchMap((change) => {
      if (!change) return Stream.empty;
      return Stream.fromEffectDrain(change === "removed" ? leave : keep(change));
    }),
    Stream.runDrain,
    Effect.forkScoped,
  );

  const followEdits = (
    state: { readonly subscribe: (changed: () => void) => () => void } | undefined,
    forgetViews: () => void,
  ) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        state?.subscribe(() => {
          forgetViews();
          store.setState(({ version }) => ({ version: version + 1 }));
        }),
      ),
      (unsubscribe) => Effect.sync(() => unsubscribe?.()),
    );
  yield* followEdits(favourites?.state, forget.favourites);
  yield* followEdits(playlists?.state, forget.playlists);
  yield* followEdits(serverLibraries, () => forget.items(everything));

  const none = Effect.void;
  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    favourites,
    /** Missing where the Source has no playlists. */
    addToPlaylist: playlists?.add,
    retryLibrary: checks.wake,
    /** Reads the whole library again, and waits until that has succeeded or failed. */
    checkAll: checks.checkAll,
    plays: plays && { record: plays.record, refresh: plays.refresh },
    refreshEdits: Effect.all(
      [favourites?.refresh ?? none, playlists?.refresh ?? none, plays?.refresh ?? none],
      { discard: true },
    ),
    setForeground: (visible: boolean) =>
      Effect.all(
        [
          checks.setForeground(visible),
          favourites?.setForeground(visible) ?? none,
          playlists?.setForeground(visible) ?? none,
          visible ? (plays?.refresh ?? none) : none,
        ],
        { discard: true },
      ),
    ...views,
    /** The same views with only what is Downloaded, and with only what holds some of it. */
    onlyDownloaded: Effect.fnUntraced(function* (downloads: DownloadedIds) {
      const here = onlyDownloadedMusic({ albums, tracks, artists }, onDevice, () =>
        downloads.downloadedIds("track"),
      );
      const { forget: forgetHere, ...only } = makeLibraryViews(
        here.albums,
        here.tracks,
        here.artists,
        here.onDevice,
        serverLibraries.isHidden,
      );
      const state = yield* followDownloaded(store, downloads, "track", () => {
        here.forget();
        forgetHere.items(everything);
      });
      const inOrder = inWholeOrder(views.playlists, () => only.playlists("name"));
      return {
        ...only,
        artists: inWholeOrder(views.artists, () => only.artists("name")),
        genres: inWholeOrder(views.genres, () => only.genres("name")),
        playlists: (order: LibraryOrder) =>
          // Nothing until the server has said once which there are.
          only.playlists("name") && inOrder(order),
        state,
      };
    }),
    /** Whatever leaves the library because the server no longer has it. Only one can follow this. */
    removedTracks: Stream.fromQueue(removedTracks),
    /** What the server no longer has, as far as this account's copy can tell. */
    goneFrom: (owner: SourceDetails) => {
      const isGone = copy.isGoneFrom(owner, () => hasEmptyLibrary(libraries.all(), tracks.all()));
      return (
        isGone && {
          track: (id: string, since: number) => !tracks.get(id) && isGone(id, since),
          album: (id: string, since: number) => !albums.get(id) && isGone(id, since),
        }
      );
    },
    /** Asks the server about a playlist that it no longer lists. Missing where the Source has none. */
    isPlaylistGone: playlists?.isGone,
    /** How much of each kind the copy has. */
    sizes: () => ({
      Tracks: tracks.size(),
      albums: albums.size(),
      artists: artists.size(),
      playlists: playlists?.state.getState().all?.length ?? 0,
    }),
    /** Those that the server divides its music into, by name, and whether this device lists them. */
    serverLibraries: serverLibraries.all,
    covers: { shown: covers.shown, load: covers.load },
  };
});

export type RunningMusicLibrary = Effect.Success<ReturnType<typeof startMusicLibrary>>;
