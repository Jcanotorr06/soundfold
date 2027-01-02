import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { makePretendCovers } from "./covers.ts";
import { startMusicLibrary } from "./music-library.ts";
import { makeNotices } from "./notices.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { LibraryOrder, PlaylistOrder } from "./sorting.ts";
import type { SourceStatus } from "./source-connection.ts";
import { type Playlist, SourceFailure, type MusicSourceService, type Track } from "./sources.ts";
import { noStorage, StorageFailure, type StorageService } from "./storage.ts";

const track = (id: string, more: Partial<Track> = {}): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
  ...more,
});
const tracks = [track("a"), track("b", { durationSeconds: 30, playedAt: 5 }), track("c")];

const playlist = (id: string, trackIds: ReadonlyArray<string>, more: Partial<Playlist> = {}) => ({
  id,
  title: `Playlist ${id}`,
  editable: true,
  trackCount: trackIds.length,
  revision: "1",
  trackIds,
  ...more,
});

/** A server whose playlists and mishaps a test can change. */
function makeServer(...playlists: ReadonlyArray<Playlist>) {
  const server = {
    playlists: new Map(playlists.map((one) => [one.id, one])),
    unreadable: Array<string>(),
    /** One that takes too long to read, while the others arrive. */
    slow: undefined as string | undefined,
    offline: false,
    /** Which playlists had their Tracks read. */
    reads: Array<string>(),
    /** How many Tracks each request added, or tried to. */
    sent: Array<number>(),
    refusal: false,
    /** Adds the Tracks, but the answer never arrives. */
    loseReply: false,
  };
  const unreachable = new SourceFailure({ reason: "unreachable" });
  const answer = <Value>(action: () => Effect.Effect<Value, SourceFailure>) =>
    Effect.suspend(() => (server.offline ? Effect.fail(unreachable) : action()));
  const source = {
    readScan: answer(() => Effect.succeed({ finishedAt: 1, trackCount: tracks.length })),
    readLibrary: Stream.fromEffect(
      answer(() => Effect.succeed({ tracks, albums: [], artists: [], unreadable: [] })),
    ),
    resolveCover: (id: string) => Effect.succeed(Redacted.make(`fixture://${id}`)),
    readPlaylists: answer(() =>
      Effect.succeed({
        items: Array.from(
          server.playlists.values(),
          ({ trackIds: _trackIds, ...summary }) => summary,
        ),
        unreadable: server.unreadable,
      }),
    ),
    readPlaylist: (id) =>
      answer(() => {
        server.reads.push(id);
        if (server.slow === id) return Effect.fail(unreachable);
        const found = server.playlists.get(id);
        return found
          ? Effect.succeed(found)
          : Effect.fail(new SourceFailure({ reason: "missing" }));
      }),
    addPlaylistTracks: (id, trackIds) =>
      answer(() => {
        server.sent.push(trackIds.length);
        const found = server.playlists.get(id);
        if (!found) return Effect.fail(new SourceFailure({ reason: "missing" }));
        if (server.refusal) return Effect.fail(new SourceFailure({ reason: "refused" }));
        // As Navidrome does, without saying so.
        const saved = trackIds.filter((trackId) => trackId !== "unknown");
        server.playlists.set(
          id,
          playlist(id, [...found.trackIds, ...saved], { revision: `${found.revision}+` }),
        );
        if (!server.loseReply) return Effect.void;
        server.offline = true;
        return Effect.fail(unreachable);
      }),
  } satisfies Partial<MusicSourceService>;
  return { server, source };
}

/** The app with its library, from when it opens. */
const open = Effect.fnUntraced(function* (
  source: ReturnType<typeof makeServer>["source"],
  storage: StorageService,
) {
  const connection = createStore<SourceStatus>(() => ({
    source: { address: "https://music.example", username: "listener" },
    storageUnavailable: false,
  }));
  const notices = yield* makeNotices;
  const library = yield* startMusicLibrary(source, connection, {
    storage,
    openCovers: () => makePretendCovers,
    tell: notices.show,
    clearNotice: notices.clear,
  });
  yield* until(
    () => library.state.getState().status === "whole" && library.playlists("name") !== undefined,
  );
  const { addToPlaylist } = library;
  if (!addToPlaylist) return yield* Effect.die("The library has no playlists");
  const trackIds = (id: string) => library.playlist(id)?.tracks.map((one) => one.id);
  return {
    ...library,
    connection,
    addToPlaylist,
    trackIds,
    notice: () => notices.state.getState().notice?.type,
  };
});

const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});

it.effect("a playlist has its Tracks in its own order, also twice, and without the server", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer(
      playlist("own", ["c", "a", "c", "not in the library"]),
      playlist("shared", ["b"], { owner: "Ann", editable: false }),
    );
    const storage = yield* makePretendStorage;
    const online = yield* open(source, storage);
    server.offline = true;
    for (const library of [online, yield* open(source, storage)]) {
      expect(library.trackIds("own")).toEqual(["c", "a", "c"]);
      expect(library.playlist("own")).toMatchObject({ durationSeconds: 180, editable: true });
      expect(library.playlist("shared")).toMatchObject({ owner: "Ann", editable: false });
      expect(library.playlist("gone")).toBeUndefined();
    }
  }),
);

it.effect("changes made elsewhere arrive, and only what may have changed is read again", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer(
      playlist("same", ["a"]),
      playlist("edited", ["a"]),
      playlist("deleted", ["a"]),
      playlist("damaged", ["a"]),
      playlist("missing a file", ["a"], { trackCount: 2 }),
    );
    // A smart playlist changes by itself, and its revision can't say so.
    const smart = playlist("smart", ["a"], { editable: false });
    const { revision: _, ...withoutRevision } = smart;
    server.playlists.set("smart", withoutRevision);
    const library = yield* open(source, yield* makePretendStorage);

    server.reads = [];
    server.playlists.set("edited", playlist("edited", ["a", "b"], { revision: "2" }));
    server.playlists.set("smart", { ...withoutRevision, trackIds: ["c"] });
    server.playlists.delete("deleted");
    server.playlists.delete("damaged");
    server.unreadable = ["damaged"];
    yield* TestClock.adjust("3 minutes");
    expect(server.reads).toEqual(["edited"]);
    expect(library.trackIds("edited")).toEqual(["a", "b"]);
    expect(library.trackIds("deleted")).toBeUndefined();
    expect(library.trackIds("damaged")).toEqual(["a"]);
    expect(library.trackIds("smart")).toEqual(["a"]);

    server.reads = [];
    yield* library.setForeground(true);
    yield* until(() => library.trackIds("smart")?.[0] === "c");
    expect([...server.reads].sort()).toEqual(["missing a file", "smart"]);
  }),
);

/** More than one request may hold. The same few Tracks again and again are the hardest to tell apart. */
const many = Array.from({ length: 12_000 }, (_, index) => tracks[(index * 7) % 3]?.id ?? "a");

it.effect.each([1, 2, 3, 4, 5, 6, 7])(
  "Tracks added offline are sent in parts and once, also when stopped after save %i",
  (stopAt) =>
    Effect.gen(function* () {
      const { server, source } = makeServer(playlist("own", ["c"]));
      const device = yield* makePretendStorage;
      yield* Effect.scoped(open(source, device));
      let saves = 0;
      // Whatever an app that was killed does after its last save never happens.
      const storage: StorageService = {
        read: device.read,
        keys: device.keys,
        write: (changes) =>
          Effect.suspend(() => {
            if (saves === stopAt) return Effect.fail(new StorageFailure({ reason: "unavailable" }));
            return Effect.map(device.write(changes), () => {
              saves += 1;
              if (saves === stopAt) server.offline = true;
            });
          }),
      };
      server.offline = true;
      const running = yield* Scope.make();
      const library = yield* open(source, storage).pipe(Scope.provide(running));
      expect(yield* library.addToPlaylist("own", many)).toBe(true);
      expect(library.trackIds("own")).toEqual(["c", ...many]);
      expect(server.playlists.get("own")?.trackIds).toEqual(["c"]);
      if (stopAt > 1) {
        server.offline = false;
        yield* library.refreshEdits;
        yield* until(() => saves === stopAt);
      }
      yield* Scope.close(running, Exit.void);

      server.offline = true;
      const again = yield* open(source, device);
      expect(again.trackIds("own")).toEqual(["c", ...many]);
      server.offline = false;
      yield* again.refreshEdits;
      yield* until(() => (server.playlists.get("own")?.trackIds.length ?? 0) > many.length);
      yield* TestClock.adjust("10 minutes");
      expect(server.playlists.get("own")?.trackIds).toEqual(["c", ...many]);
      expect(Math.max(...server.sent)).toBe(5000);
      expect(again.trackIds("own")).toEqual(["c", ...many]);
      expect(again.notice()).toBeUndefined();
    }),
);

it.effect.each([
  ["reached the server", true],
  ["never reached it", false],
])("Tracks whose reply was lost are added once when the request %s", (_, arrives) =>
  Effect.gen(function* () {
    // It has the same Tracks at its end already.
    const { server, source } = makeServer(playlist("own", ["a", "b"]));
    const storage = yield* makePretendStorage;
    const running = yield* Scope.make();
    const library = yield* open(source, storage).pipe(Scope.provide(running));
    if (arrives) server.loseReply = true;
    else server.offline = true;
    yield* library.addToPlaylist("own", ["a", "unknown", "b"]);
    yield* until(() => server.offline);
    yield* TestClock.adjust("1 minute");
    yield* Scope.close(running, Exit.void);

    // Another app adds something meanwhile.
    const saved = server.playlists.get("own")?.trackIds ?? [];
    server.playlists.set("own", playlist("own", [...saved, "c"], { revision: "other" }));
    server.loseReply = false;
    server.offline = false;
    const again = yield* open(source, storage);
    yield* TestClock.adjust("10 minutes");
    const added = arrives ? ["a", "b", "c"] : ["c", "a", "b"];
    expect(server.playlists.get("own")?.trackIds).toEqual(["a", "b", ...added]);
    expect(again.trackIds("own")).toEqual(["a", "b", ...added]);
    expect(server.sent).toHaveLength(1);
  }),
);

it.effect.each(["refused", "deleted elsewhere", "without the Track"])(
  "a playlist that is %s loses the added Track with a notice, and it isn't sent again",
  (why) =>
    Effect.gen(function* () {
      const { server, source } = makeServer(playlist("own", ["a"]), playlist("other", ["a"]));
      const library = yield* open(source, yield* makePretendStorage);
      server.offline = true;
      const added = why === "without the Track" ? "unknown" : "b";
      yield* library.addToPlaylist("own", [added]);
      yield* library.addToPlaylist("other", ["c"]);
      if (why === "refused") server.refusal = true;
      if (why === "deleted elsewhere") server.playlists.delete("own");
      server.offline = false;
      yield* library.refreshEdits;
      yield* until(() => library.notice() === "playlist-refused");
      expect(library.trackIds("own")).toEqual(why === "deleted elsewhere" ? undefined : ["a"]);
      const { length } = server.sent;
      server.refusal = false;
      yield* TestClock.adjust("10 minutes");
      expect(server.sent.length).toBeLessThanOrEqual(Math.max(length, 2));
      // What was added to another playlist still arrives.
      if (why !== "refused") expect(library.trackIds("other")).toEqual(["a", "c"]);
    }),
);

it.effect("nothing can be added to somebody else's playlist, or without storage", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer(
      playlist("own", ["a"]),
      playlist("shared", ["a"], { owner: "Ann", editable: false }),
    );
    const library = yield* open(source, yield* makePretendStorage);
    expect(yield* library.addToPlaylist("shared", ["b"])).toBe(false);
    expect(library.trackIds("shared")).toEqual(["a"]);

    const withoutStorage = yield* open(source, noStorage);
    expect(yield* withoutStorage.addToPlaylist("own", ["b"])).toBe(false);
    expect(withoutStorage.notice()).toBe("playlist-unsaved");
    expect(withoutStorage.trackIds("own")).toEqual(["a"]);
    expect(server.sent).toEqual([]);
  }),
);

it.effect("playlists sort as every view does, and their Tracks by each column of the table", () =>
  Effect.gen(function* () {
    const { source } = makeServer(
      playlist("2", ["b", "c", "b", "a"], { title: "The Zoo", addedAt: 2 }),
      playlist("1", ["c"], { title: "Morning", addedAt: 1 }),
    );
    const library = yield* open(source, yield* makePretendStorage);
    const titles = (order: LibraryOrder) => library.playlists(order)?.map(({ title }) => title);
    expect(titles("name")).toEqual(["Morning", "The Zoo"]);
    expect(titles("recently-added")).toEqual(["The Zoo", "Morning"]);
    // Only one of them has a Track that was ever played.
    expect(titles("recently-played")).toEqual(["The Zoo", "Morning"]);

    const shown = (...order: [PlaylistOrder, boolean]) =>
      library.playlistTracks("2", ...order).map(({ id }) => id);
    expect(shown("playlist", false)).toEqual(["b", "c", "b", "a"]);
    expect(shown("name", false)).toEqual(["a", "b", "b", "c"]);
    expect(shown("length", true)).toEqual(["a", "c", "b", "b"]);
    expect(library.playlistTracks("2", "name", false)).toBe(
      library.playlistTracks("2", "name", false),
    );
  }),
);

it.effect("a playlist that can't be read holds up neither the others nor what goes into them", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer(playlist("big", ["a"]), playlist("small", ["a"]));
    server.slow = "big";
    const storage = yield* makePretendStorage;
    const library = yield* open(source, storage);
    expect(library.trackIds("small")).toEqual(["a"]);
    yield* library.addToPlaylist("small", ["b"]);
    yield* until(() => server.sent.length > 0);
    expect(server.playlists.get("small")?.trackIds).toEqual(["a", "b"]);

    // It is tried again by itself, and from then on it keeps its last good version.
    server.slow = undefined;
    yield* until(() => library.trackIds("big") !== undefined);
    server.slow = "big";
    server.playlists.set("big", playlist("big", ["b"], { revision: "2" }));
    server.playlists.set("small", playlist("small", ["c"], { revision: "2" }));
    yield* library.refreshEdits;
    yield* until(() => library.trackIds("small")?.[0] === "c");
    expect(library.trackIds("big")).toEqual(["a"]);
    expect(library.notice()).toBeUndefined();
  }),
);

it.effect("returning to the app also reads what may have changed without a sign of it", () =>
  Effect.gen(function* () {
    const { revision: _, ...smart } = playlist("smart", ["a"], { editable: false });
    const { server, source } = makeServer(smart);
    const library = yield* open(source, yield* makePretendStorage);
    server.playlists.set("smart", { ...smart, trackIds: ["b"] });
    yield* library.refreshEdits;
    yield* until(() => library.trackIds("smart")?.[0] === "b");
  }),
);

it.effect("signing in again also reads what may have changed without a sign of it", () =>
  Effect.gen(function* () {
    const { revision: _, ...smart } = playlist("smart", ["a"], { editable: false });
    const { server, source } = makeServer(smart);
    const library = yield* open(source, yield* makePretendStorage);
    const account = library.connection.getState().source;
    if (!account) return yield* Effect.die("It is signed in");
    library.connection.setState({ source: undefined, remembered: account });
    yield* TestClock.adjust("1 second");
    expect(library.trackIds("smart")).toEqual(["a"]);
    server.playlists.set("smart", { ...smart, trackIds: ["b"] });
    library.connection.setState({ source: { ...account } });
    yield* until(() => library.trackIds("smart")?.[0] === "b");
  }),
);
