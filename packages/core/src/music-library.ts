import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { makeCovers, type OpenCovers } from "./covers.ts";
import { startFavourites } from "./favourites.ts";
import type { Notice } from "./notices.ts";
import { makeKeptItems } from "./kept-items.ts";
import { makeLibraryViews } from "./library-views.ts";
import { startMusicPlays } from "./music-plays.ts";
import { logOperation } from "./observability.ts";
import { startPlaylists } from "./playlists.ts";
import { lessAndLessOften } from "./retrying.ts";
import { accountsOf, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import {
  Album,
  LibraryName,
  Track,
  type MusicLibraryPart,
  type MusicPlaylistService,
  type MusicSourceService,
} from "./sources.ts";
import { noStorage, Storage, type StorageChange, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

export type MusicLibraryState = {
  /** Goes up with every change. Ask for the albums again when it does. */
  readonly version: number;
  /**
   * The copy is "opening" while it is read from storage, then "loading" until everything has arrived
   * once. What is there can be used all along. Later changes arrive while it is "whole".
   */
  readonly status: "opening" | "loading" | "whole";
  /** How much has arrived while it is loading, from 0 to 1. */
  readonly share: number;
};

/** The server is looking for changed files, or did so while its library was being read. */
class ServerBusy extends Data.TaggedError("ServerBusy")<{}> {}

const HEAD = { area: "library", key: "music" } as const;
const Head = Schema.Struct({
  address: Schema.String,
  username: Schema.String,
  /** How many records there are of each kind. */
  albums: Schema.Int,
  tracks: Schema.Int,
  artists: Schema.Int,
  /** When the server had last finished looking for files, once the copy holds all of that. */
  scannedAt: Schema.optionalKey(Schema.Finite),
});

/**
 * The device's own copy of the music Library. It is held in memory, and storage only saves and loads
 * it. It starts by itself when the connection is signed in, and works without storage too.
 */
export const startMusicLibrary = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "readLibrary" | "readScan" | "resolveCover"> &
    Partial<
      Pick<
        MusicSourceService,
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
    readonly tell?: (notice: Notice) => Effect.Effect<void>;
    readonly clearNotice?: (cause: string) => Effect.Effect<void>;
  },
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const store = createStore<MusicLibraryState>(() => ({ version: 0, status: "opening", share: 0 }));

  const albums = makeKeptItems("albums", Schema.fromJsonString(Schema.Array(Album)));
  const tracks = makeKeptItems("tracks", Schema.fromJsonString(Schema.Array(Track)));
  const artists = makeKeptItems("artists", Schema.fromJsonString(Schema.Array(LibraryName)));

  const { readFavourites, setFavourite } = source;
  const favourites =
    readFavourites && setFavourite
      ? yield* startFavourites(
          { readFavourites, setFavourite },
          connection,
          device.storage,
          device.tell,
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
        )
      : undefined;
  const covers = yield* makeCovers(source.resolveCover);

  /** Whose library it is. */
  let account: SourceDetails | undefined;
  let scannedAt: number | undefined;
  /** What another account left in storage. */
  let leftovers: ReadonlyArray<StorageChange> = [];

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
  const { forget, ...views } = makeLibraryViews(albums, tracks, artists, {
    played: () => plays?.times() ?? { albums: new Map(), tracks: new Map() },
    favourites: () => favourites?.state.getState(),
    playlists: () => playlists?.state.getState().all,
  });

  function publish(
    changed: Parameters<typeof forget.items>[0],
    status: MusicLibraryState["status"] = scannedAt === undefined ? "loading" : "whole",
    share = 0,
  ) {
    forget.items(changed);
    store.setState(({ version }) => ({ version: version + 1, status, share }));
  }

  /** Without storage, the copy lasts until the app closes. */
  const save = Effect.suspend(() => {
    if (!account) return Effect.void;
    const written = {
      albums: albums.unsaved(),
      tracks: tracks.unsaved(),
      artists: artists.unsaved(),
    };
    const head: typeof Head.Type = {
      ...account,
      albums: albums.recordCount(),
      tracks: tracks.recordCount(),
      artists: artists.recordCount(),
      ...(scannedAt === undefined ? {} : { scannedAt }),
    };
    return storage
      .write([
        ...leftovers,
        ...written.albums.values(),
        ...written.tracks.values(),
        ...written.artists.values(),
        { ...HEAD, value: JSON.stringify(head) },
      ])
      .pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            leftovers = [];
            albums.saved(written.albums);
            tracks.saved(written.tracks);
            artists.saved(written.artists);
          }),
        ),
      );
  });

  /** Loads what is stored for this account. */
  const open = Effect.fnUntraced(function* (owner: SourceDetails) {
    albums.clear();
    tracks.clear();
    artists.clear();
    account = owner;
    scannedAt = undefined;
    leftovers = [];
    publish({ albums: true, tracks: true, artists: true }, "opening");

    const saved = yield* Effect.option(storage.read(HEAD));
    const head = Option.getOrUndefined(
      Schema.decodeUnknownOption(Schema.fromJsonString(Head))(Option.getOrUndefined(saved)),
    );
    if (!head) return;
    if (head.address !== owner.address || head.username !== owner.username) {
      leftovers = [
        ...albums.remove(head.albums),
        ...tracks.remove(head.tracks),
        ...artists.remove(head.artists),
      ];
      return;
    }
    // The albums first, because the library opens on them.
    const inOrder = [yield* albums.load(storage, head.albums)];
    publish({ albums: true, tracks: false, artists: false }, "opening");
    inOrder.push(yield* tracks.load(storage, head.tracks));
    inOrder.push(yield* artists.load(storage, head.artists));
    // A damaged copy is read from the server again.
    if (inOrder.every(Boolean)) scannedAt = head.scannedAt;
  });

  /** Whether this run has read everything once, even if a scan made it miss something. */
  let readOnce = false;

  const check = Effect.gen(function* () {
    const before = yield* source.readScan;
    if (scannedAt !== undefined && scannedAt === before.finishedAt) return;
    // A scan moves things to other pages. There is no hurry once there is something to show.
    if (before.finishedAt === undefined && (readOnce || scannedAt !== undefined))
      return yield* new ServerBusy();

    const seen = {
      albums: new Set<string>(),
      tracks: new Set<string>(),
      artists: new Set<string>(),
    };
    const unreadable = new Set<string | undefined>();
    let saves = true;
    const merge = Effect.fnUntraced(function* (part: MusicLibraryPart) {
      let [newAlbums, newTracks, newArtists] = [false, false, false];
      for (const album of part.albums) {
        seen.albums.add(album.id);
        if (albums.put(album)) newAlbums = true;
      }
      for (const track of part.tracks) {
        seen.tracks.add(track.id);
        if (tracks.put(track)) newTracks = true;
      }
      for (const artist of part.artists) {
        seen.artists.add(artist.id);
        if (artists.put(artist)) newArtists = true;
      }
      for (const id of part.unreadable) unreadable.add(id);
      publish(
        { albums: newAlbums, tracks: newTracks, artists: newArtists },
        undefined,
        Math.min(1, seen.tracks.size / Math.max(1, before.trackCount)),
      );
      // When storage is full, trying again with ever more would only slow down the rest.
      if (saves) saves = Option.isSome(yield* Effect.option(save));
    });
    yield* Stream.runForEach(source.readLibrary, merge);
    readOnce = true;

    const after = yield* source.readScan;
    if (before.finishedAt === undefined || after.finishedAt !== before.finishedAt)
      return yield* new ServerBusy();
    // An unreadable item keeps its last good copy. One without an ID could be any of them. And a
    // library that is suddenly empty is more likely a disk that isn't there.
    const gone = { albums: false, tracks: false, artists: false };
    if (seen.tracks.size > 0 && !unreadable.has(undefined)) {
      const present = (ids: ReadonlySet<string>, id: string) => ids.has(id) || unreadable.has(id);
      gone.albums = albums.keepOnly((id) => present(seen.albums, id));
      gone.tracks = tracks.keepOnly((id) => present(seen.tracks, id));
      gone.artists = artists.keepOnly((id) => present(seen.artists, id));
    }
    scannedAt = before.finishedAt;
    yield* Effect.ignore(save);
    publish(gone);
  });

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* covers.open(device.openCovers(owner));
    yield* open(owner);
    readOnce = false;
    publish({ albums: false, tracks: true, artists: true });
    yield* logOperation("command.library.check", check).pipe(
      Effect.retry({
        schedule: lessAndLessOften,
        // A rejected sign-in stays rejected. #111 offers the listener to sign in again.
        while: (error) => error instanceof ServerBusy || error.reason !== "sign-in-required",
      }),
      Effect.ignore,
    );
  });

  yield* accountsOf(connection).pipe(
    Stream.switchMap((owner) => (owner ? Stream.fromEffectDrain(keep(owner)) : Stream.empty)),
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

  const none = Effect.void;
  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    favourites,
    /** Missing where the Source has no playlists. */
    addToPlaylist: playlists?.add,
    plays: plays && { record: plays.record, refresh: plays.refresh },
    refreshEdits: Effect.all(
      [favourites?.refresh ?? none, playlists?.refresh ?? none, plays?.refresh ?? none],
      { discard: true },
    ),
    setForeground: (visible: boolean) =>
      Effect.all(
        [
          favourites?.setForeground(visible) ?? none,
          playlists?.setForeground(visible) ?? none,
          visible ? (plays?.refresh ?? none) : none,
        ],
        { discard: true },
      ),
    ...views,
    covers: { shown: covers.shown, load: covers.load },
  };
});

export type RunningMusicLibrary = Effect.Success<ReturnType<typeof startMusicLibrary>>;
