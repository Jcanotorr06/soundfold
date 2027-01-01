import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startMusicLibrary } from "./music-library.ts";
import { makePretendCovers } from "./covers.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import { type FollowedSettings, withLibraryHidden } from "./server-libraries.ts";
import type { Settings } from "./settings.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import { SourceFailure, type MusicLibraryPart, type MusicScan } from "./sources.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const track = (id: string, albumId: string, trackNumber: number) => ({
  id,
  title: `Track ${id}`,
  albumId,
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
  trackNumber,
});
const album = (id: string, title = `Album ${id}`) => ({
  id,
  title,
  artist: "Artist",
  artistIds: ["artist"],
});
const part = (more: Partial<MusicLibraryPart>): MusicLibraryPart => ({
  tracks: [],
  albums: [],
  artists: [],
  unreadable: [],
  ...more,
});
const first = part({ albums: [album("1"), album("2")], tracks: [track("b", "1", 2)] });
const second = part({ tracks: [track("a", "1", 1), track("c", "2", 1)] });

/** A server whose library and mishaps a test can change. */
function makeServer() {
  const server = {
    parts: [first, second] as ReadonlyArray<MusicLibraryPart>,
    /** Fails after the parts that it still sends. */
    failure: undefined as SourceFailure["reason"] | undefined,
    scan: { finishedAt: 1, trackCount: 3 } as MusicScan,
    /** Happens while the library is being read. */
    whileReading: Effect.void,
    reads: 0,
    scanReads: 0,
    /** What a new device gets first, and what happens after it. */
    forHome: [] as ReadonlyArray<MusicLibraryPart>,
    home: Effect.void as Effect.Effect<void, SourceFailure>,
    homeReads: 0,
  };
  const source = {
    readScan: Effect.sync(() => {
      server.scanReads += 1;
      return server.scan;
    }),
    readLibrary: Stream.suspend(() => {
      server.reads += 1;
      const { failure } = server;
      const end = failure
        ? Stream.fail(new SourceFailure({ reason: failure }))
        : Stream.fromEffectDrain(server.whileReading);
      return Stream.concat(Stream.fromIterable(server.parts), end);
    }),
    resolveCover: (id: string) => Effect.succeed(Redacted.make(`fixture://${id}`)),
    readMusicForHome: Stream.suspend(() => {
      server.homeReads += 1;
      return Stream.concat(
        Stream.fromIterable(server.forHome),
        Stream.fromEffectDrain(server.home),
      );
    }),
  };
  return { server, source };
}

const account = { address: "https://music.example", username: "fixture" };

/** Starts the library as an app does, signed in and with what is stored. */
const start = Effect.fnUntraced(function* (
  source: ReturnType<typeof makeServer>["source"],
  storage: StorageService,
  signedIn: SourceDetails = account,
  settings?: FollowedSettings,
) {
  const connection = createStore<SourceStatus>(() => ({
    source: signedIn,
    storageUnavailable: false,
  }));
  const library = yield* startMusicLibrary(source, connection, {
    storage,
    openCovers: () => makePretendCovers,
    ...(settings && { settings }),
  });
  return { ...library, connection };
});
type Library = Effect.Success<ReturnType<typeof start>>;

/** Lets time pass until the library, or the server, is where the test needs it. */
const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});
const whole = (library: Library) => until(() => library.state.getState().status === "whole");

const shown = (library: Library) => library.albums("name").map(({ title }) => title);
const tracksOf = (library: Library, id: string) => library.album(id)?.tracks.map((each) => each.id);

/** What a first run leaves in storage. */
const makeStoredCopy = Effect.fnUntraced(function* (
  source: ReturnType<typeof makeServer>["source"],
) {
  const storage = yield* makePretendStorage;
  yield* Effect.scoped(Effect.flatMap(start(source, storage), whole));
  return storage;
});

it.effect("albums and their Tracks arrive, and are there after a restart without the server", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makePretendStorage;
    const library = yield* start(source, storage);
    yield* whole(library);
    expect(shown(library)).toEqual(["Album 1", "Album 2"]);
    expect(tracksOf(library, "1")).toEqual(["a", "b"]);

    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toEqual(["Album 1", "Album 2"]);
    expect(tracksOf(again, "1")).toEqual(["a", "b"]);
    // Nothing changed on the server, so there was nothing to read.
    expect(server.reads).toBe(1);
  }),
);

it.effect("a new device can play the newest albums before the library arrives", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makePretendStorage;
    const newest = { ...album("9"), addedAt: 9 };
    server.forHome = [part({ albums: [newest] }), part({ tracks: [track("z", "9", 1)] })];
    server.parts = [];
    server.whileReading = Effect.never;
    const running = yield* Scope.make();
    const library = yield* start(source, storage).pipe(Scope.provide(running));
    yield* until(() => server.reads > 0);
    expect(tracksOf(library, "9")).toEqual(["z"]);
    expect(library.state.getState()).toMatchObject({ status: "loading", share: 0 });
    yield* Scope.close(running, Exit.void);

    // What the whole library no longer has doesn't stay because it came first.
    server.parts = [first, second];
    server.whileReading = Effect.void;
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toEqual(["Album 1", "Album 2"]);

    const { homeReads } = server;
    server.scan = { finishedAt: 2, trackCount: 3 };
    const later = yield* start(source, storage);
    yield* until(() => server.reads > 2);
    yield* whole(later);
    expect(server.homeReads).toBe(homeReads);
  }),
);

it.effect("the newest albums are asked for once, however often the library is tried again", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.forHome = [part({ albums: [album("9")] })];
    server.failure = "unreachable";
    yield* start(source, yield* makePretendStorage);
    yield* until(() => server.reads > 2);
    expect(server.homeReads).toBe(1);
  }),
);

for (const [mishap, home] of [
  ["fail", Effect.fail(new SourceFailure({ reason: "server-error" }))],
  ["never end", Effect.never],
] as const) {
  it.effect(`the library arrives also when the newest albums ${mishap}`, () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      server.home = home;
      const library = yield* start(source, yield* makePretendStorage);
      yield* whole(library);
      expect(shown(library)).toEqual(["Album 1", "Album 2"]);
    }),
  );
}

it.effect("what has arrived can be used while the rest is on its way, also after a restart", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makePretendStorage;
    server.parts = [first];
    server.whileReading = Effect.never;
    const running = yield* Scope.make();
    const library = yield* start(source, storage).pipe(Scope.provide(running));
    yield* until(() => library.albums("name").length > 0);
    expect(tracksOf(library, "1")).toEqual(["b"]);
    expect(library.state.getState()).toMatchObject({ status: "loading", share: 1 / 3 });
    yield* Scope.close(running, Exit.void);

    server.failure = "unreachable";
    server.parts = [];
    const again = yield* start(source, storage);
    yield* until(() => server.reads > 2);
    expect(shown(again)).toEqual(["Album 1", "Album 2"]);
    expect(again.state.getState().status).toBe("loading");

    server.parts = [first, second];
    server.failure = undefined;
    server.whileReading = Effect.void;
    yield* whole(again);
    expect(tracksOf(again, "1")).toEqual(["a", "b"]);
  }),
);

it.effect("after a new scan the copy changes in place, and what is gone leaves", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    server.scan = { finishedAt: 2, trackCount: 1 };
    server.parts = [part({ albums: [album("1", "Renamed")], tracks: [track("b", "1", 2)] })];
    const statuses = new Set<string>();
    const library = yield* start(source, storage);
    library.state.subscribe(({ status }) => statuses.add(status));
    yield* until(() => library.albums("name").length === 1);
    expect(shown(library)).toEqual(["Renamed"]);
    expect(library.album("2")).toBeUndefined();
    expect(tracksOf(library, "1")).toEqual(["b"]);
    const [removed] = yield* Stream.runCollect(Stream.take(library.removedTracks, 1));
    expect(removed).toEqual({ owner: account, trackIds: new Set(["a", "c"]) });
    // The progress line is only for the first time.
    expect(statuses).not.toContain("loading");

    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toEqual(["Renamed"]);
    expect(server.reads).toBe(2);
  }),
);

it.effect("while the app is open, a new scan is noticed within minutes", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    yield* TestClock.adjust("30 minutes");
    // Asking about the scan is enough while there is none.
    expect(server.reads).toBe(1);

    server.scan = { finishedAt: 2, trackCount: 3 };
    server.parts = [first, second, part({ albums: [album("3")], tracks: [track("d", "3", 1)] })];
    yield* TestClock.adjust("5 minutes");
    expect(shown(library)).toEqual(["Album 1", "Album 2", "Album 3"]);
    expect(server.reads).toBe(2);
  }),
);

it.effect("nothing is asked while the app is hidden, and everything on coming back", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    yield* library.setForeground(false);
    server.scan = { finishedAt: 2, trackCount: 3 };
    const { scanReads } = server;
    yield* TestClock.adjust("1 hour");
    expect(server.scanReads).toBe(scanReads);
    yield* library.setForeground(true);
    yield* TestClock.adjust("1 second");
    expect(server.reads).toBe(2);
  }),
);

it.effect("a full check reads everything, also without a new scan, and ends once it has", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.parts = [part({ albums: [album("1", "Renamed")], tracks: [track("b", "1", 2)] })];
    server.whileReading = Effect.sleep("10 seconds");
    const checking = yield* Effect.forkChild(library.checkAll);
    yield* TestClock.adjust("9 seconds");
    expect(checking.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust("2 seconds");
    expect(checking.pollUnsafe()).toBeDefined();
    expect(shown(library)).toEqual(["Renamed"]);
    // The next one is an ordinary check again.
    yield* TestClock.adjust("1 hour");
    expect(server.reads).toBe(2);
  }),
);

it.effect("a full check that fails ends too, and is made up for once the server answers", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.failure = "unreachable";
    server.parts = [];
    const checking = yield* Effect.forkChild(library.checkAll);
    yield* TestClock.adjust("1 millis");
    expect(checking.pollUnsafe()).toBeDefined();
    expect(shown(library)).toEqual(["Album 1", "Album 2"]);
    server.failure = undefined;
    server.parts = [first];
    yield* until(() => shown(library).length === 2 && tracksOf(library, "1")?.length === 1);
  }),
);

it.effect("a full check ends at once while no account is signed in", () =>
  Effect.gen(function* () {
    const { source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    library.connection.setState({ source: undefined });
    yield* TestClock.adjust("1 second");
    yield* library.checkAll;
  }),
);

for (const [name, mishap] of [
  ["a reply that fails halfway", { parts: [first], failure: "server-error" as const }],
  ["an unexpectedly empty reply", { parts: [part({})] }],
  [
    "an item without an ID that can't be read",
    { parts: [part({ ...first, unreadable: [undefined] })] },
  ],
] as const) {
  it.effect(`${name} never removes anything`, () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const storage = yield* makeStoredCopy(source);
      Object.assign(server, mishap, { scan: { finishedAt: 2, trackCount: 3 } });
      const library = yield* start(source, storage);
      yield* until(() => server.reads > 1);
      const removed = yield* Effect.forkChild(Stream.runHead(library.removedTracks));
      yield* TestClock.adjust("1 minute");
      expect(shown(library)).toEqual(["Album 1", "Album 2"]);
      expect(tracksOf(library, "1")).toEqual(["a", "b"]);
      expect(removed.pollUnsafe()).toBeUndefined();
    }),
  );
}

it.effect(
  "an item that can no longer be read keeps its last good copy, and others still leave",
  () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const storage = yield* makeStoredCopy(source);
      server.scan = { finishedAt: 2, trackCount: 2 };
      server.parts = [
        part({ albums: [album("1")], tracks: [track("b", "1", 2)], unreadable: ["a"] }),
      ];
      const library = yield* start(source, storage);
      yield* until(() => library.albums("name").length === 1);
      expect(tracksOf(library, "1")).toEqual(["a", "b"]);
    }),
);

it.effect("a library that was scanned while it was read is read again before anything leaves", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    // The scan moves the second page, so its Tracks are missed.
    server.scan = { finishedAt: 2, trackCount: 3 };
    server.parts = [first];
    server.whileReading = Effect.sync(() => {
      server.scan = { trackCount: 3 };
    });
    const library = yield* start(source, storage);
    yield* until(() => server.reads === 2 && server.scan.finishedAt === undefined);
    yield* TestClock.adjust("10 minutes");
    // It waits for the scan to end instead of reading a list that still moves.
    expect(server.reads).toBe(2);
    expect(tracksOf(library, "2")).toEqual(["c"]);

    server.scan = { finishedAt: 3, trackCount: 2 };
    server.whileReading = Effect.void;
    server.parts = [part({ albums: [album("1")], tracks: [track("b", "1", 2)] })];
    yield* until(() => library.albums("name").length === 1);
    expect(tracksOf(library, "1")).toEqual(["b"]);
  }),
);

it.effect(
  "another account never sees the first one's library, and leaves nothing of it behind",
  () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const storage = yield* makeStoredCopy(source);
      const written = new Map<string, string | undefined>();
      const watched: StorageService = {
        ...storage,
        write: (changes) => {
          for (const { key, value } of changes) written.set(key, value);
          return storage.write(changes);
        },
      };
      server.parts = [part({ albums: [album("3")], tracks: [track("d", "3", 1)] })];
      const library = yield* start(source, watched, { ...account, username: "other" });
      yield* whole(library);
      expect(shown(library)).toEqual(["Album 3"]);
      expect([...written.values()].join("")).not.toContain("Album 1");
      const again = yield* start(source, storage, { ...account, username: "other" });
      yield* whole(again);
      expect(shown(again)).toEqual(["Album 3"]);
    }),
);

it.effect("a damaged copy is read from the server again", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    yield* storage.write([{ area: "library", key: "music/tracks/0", value: "[{" }]);
    const library = yield* start(source, storage);
    yield* whole(library);
    expect(server.reads).toBe(2);
    expect(tracksOf(library, "1")).toEqual(["a", "b"]);
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(tracksOf(again, "1")).toEqual(["a", "b"]);
  }),
);

it.effect("a copy from before genres were kept is used, and read from the server again", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    yield* storage.write([{ area: "format", key: "version", value: "1" }]);
    server.parts = [part({ ...first, albums: [{ ...album("1"), genres: ["Folk"] }] }), second];
    const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
    server.whileReading = Effect.promise(() => held);
    const library = yield* start(source, storage);
    yield* until(() => server.reads === 2);
    expect(shown(library)).toEqual(["Album 1", "Album 2"]);
    letGo();
    yield* Effect.promise(() => held);
    yield* whole(library);
    expect(library.genre("Folk")?.albums.map(({ id }) => id)).toEqual(["1"]);

    const again = yield* start(source, storage);
    yield* whole(again);
    expect(again.genre("Folk")).toBeDefined();
    expect(server.reads).toBe(2);
  }),
);

it.effect("the library works without storage", () =>
  Effect.gen(function* () {
    const { source } = makeServer();
    const full: StorageService = {
      read: () => Effect.undefined,
      keys: () => Effect.succeed([]),
      write: () => Effect.fail(new StorageFailure({ reason: "full" })),
    };
    const library = yield* start(source, full);
    yield* whole(library);
    expect(shown(library)).toEqual(["Album 1", "Album 2"]);
  }),
);

it.effect("a library of many records comes back whole", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const ids = Array.from({ length: 1300 }, (_, index) => String(index));
    server.parts = [
      part({ albums: ids.map((id) => album(id)), tracks: ids.map((id) => track(id, id, 1)) }),
    ];
    const library = yield* start(source, yield* makeStoredCopy(source));
    yield* whole(library);
    expect(library.albums("name")).toHaveLength(1300);
    expect(tracksOf(library, "1299")).toEqual(["1299"]);
    expect(server.reads).toBe(1);
  }),
);

/** Enough albums for two stored records, which hold 500 each. */
function makeLongLibrary() {
  const { server, source } = makeServer();
  const ids = Array.from({ length: 700 }, (_, index) => String(index + 1));
  server.parts = [
    part({ albums: ids.map((id) => album(id)), tracks: ids.map((id) => track(id, id, 1)) }),
  ];
  server.scan = { finishedAt: 1, trackCount: ids.length };
  return { server, source };
}

it.effect("a damaged record is repaired, so that the next start reads nothing again", () =>
  Effect.gen(function* () {
    const { server, source } = makeLongLibrary();
    const storage = yield* makeStoredCopy(source);
    yield* storage.write([{ area: "library", key: "music/albums/0", value: "[{" }]);
    yield* Effect.scoped(Effect.flatMap(start(source, storage), whole));
    expect(server.reads).toBe(2);
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(server.reads).toBe(2);
    expect(shown(again)).toHaveLength(700);
  }),
);

it.effect("a record that couldn't be read for a moment leaves no album twice", () =>
  Effect.gen(function* () {
    const { source } = makeLongLibrary();
    const storage = yield* makeStoredCopy(source);
    const unsteady: StorageService = {
      ...storage,
      read: (key) =>
        key.key === "music/albums/0"
          ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
          : storage.read(key),
    };
    yield* Effect.scoped(Effect.flatMap(start(source, unsteady), whole));
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toHaveLength(700);
  }),
);

it.effect("going back to the first account keeps what is stored for it", () =>
  Effect.gen(function* () {
    const { server, source } = makeLongLibrary();
    const storage = yield* makeStoredCopy(source);
    const { parts } = server;
    const library = yield* start(source, storage);
    yield* whole(library);
    // The other account's library never arrives.
    server.failure = "unreachable";
    server.parts = [];
    library.connection.setState({ source: { ...account, username: "other" } });
    yield* until(() => shown(library).length === 0);
    server.failure = undefined;
    server.scan = { finishedAt: 2, trackCount: 700 };
    server.parts = [...parts, part({ albums: [album("1", "Renamed")] })];
    library.connection.setState({ source: account });
    yield* until(() => shown(library).includes("Renamed"));
    yield* whole(library);

    const reads = server.reads;
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toHaveLength(700);
    expect(server.reads).toBe(reads);
  }),
);

it.effect("a library that is hidden on this device leaves the lists, and can still be opened", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const settings = createStore<Pick<Settings, "hiddenLibraries">>(() => ({
      hiddenLibraries: [],
    }));
    server.parts = [
      part({
        libraries: [
          { id: "1", title: "Music" },
          { id: "2", title: "Children" },
        ],
        artists: [
          { id: "artist", title: "Artist" },
          { id: "singer", title: "Singer" },
        ],
        albums: [
          { ...album("1"), libraryId: "1", genres: ["Folk"] },
          { ...album("2"), libraryId: "2", genres: ["Songs"], artistIds: ["singer"] },
        ],
        tracks: [
          { ...track("a", "1", 1), libraryId: "1" },
          { ...track("c", "2", 1), libraryId: "2", artistIds: ["singer"] },
        ],
      }),
    ];
    const storage = yield* makePretendStorage;
    const library = yield* start(source, storage, account, settings);
    yield* whole(library);
    const listed = (from: Library) => ({
      albums: shown(from),
      tracks: from.tracks("name").map(({ id }) => id),
      artists: from.artists("name").map(({ title }) => title),
      genres: from.genres("name").map(({ title }) => title),
      searched: from.everything().albums.map(({ id }) => id),
    });
    const all = {
      albums: ["Album 1", "Album 2"],
      tracks: ["a", "c"],
      artists: ["Artist", "Singer"],
      genres: ["Folk", "Songs"],
      searched: ["1", "2"],
    };
    expect(listed(library)).toEqual(all);

    const [children, music] = library.serverLibraries();
    if (!children || !music) return yield* Effect.die("both libraries should be known");
    expect([children.title, music.title]).toEqual(["Children", "Music"]);
    const { version } = library.state.getState();
    settings.setState(withLibraryHidden([], children, true));
    expect(library.state.getState().version).toBeGreaterThan(version);
    const one = {
      albums: ["Album 1"],
      tracks: ["a"],
      artists: ["Artist"],
      genres: ["Folk"],
      searched: ["1"],
    };
    expect(listed(library)).toEqual(one);
    expect(library.serverLibraries().map(({ isHidden }) => isHidden)).toEqual([true, false]);
    // What plays, a Queue or a playlist can still lead to it.
    expect(tracksOf(library, "2")).toEqual(["c"]);
    expect(library.track("c")).toBeDefined();

    const again = yield* start(source, storage, account, settings);
    yield* whole(again);
    expect(listed(again)).toEqual(one);

    // The one that was still listed is gone from the server.
    server.scan = { finishedAt: 2, trackCount: 1 };
    server.parts = [
      part({
        libraries: [{ id: "2", title: "Children" }],
        albums: [{ ...album("2"), libraryId: "2" }],
        tracks: [{ ...track("c", "2", 1), libraryId: "2" }],
      }),
    ];
    yield* again.checkAll;
    expect(shown(again)).toEqual(["Album 2"]);
  }),
);

it.effect("an album knows its discs and its length", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.parts = [
      part({
        albums: [album("1")],
        tracks: [{ ...track("b", "1", 1), discNumber: 2 }, track("a", "1", 1)],
      }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    const shownAlbum = library.album("1");
    expect(shownAlbum?.durationSeconds).toBe(120);
    expect(shownAlbum?.discs.map(({ number, tracks }) => [number, tracks[0]?.id])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  }),
);

it.effect("one of the server's libraries that is suddenly empty keeps its music", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const libraries = [
      { id: "1", title: "Music" },
      { id: "2", title: "Children" },
    ];
    const music = part({
      libraries,
      artists: [{ id: "artist", title: "Artist" }],
      albums: [{ ...album("1"), libraryId: "1" }],
      tracks: [{ ...track("a", "1", 1), libraryId: "1" }],
    });
    server.parts = [
      music,
      part({
        libraries,
        artists: [{ id: "singer", title: "Singer" }],
        albums: [{ ...album("2"), artistIds: ["singer"], libraryId: "2" }],
        tracks: [{ ...track("c", "2", 1), libraryId: "2" }],
      }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    const removed = yield* Effect.forkChild(Stream.runHead(library.removedTracks));
    server.parts = [music];
    yield* library.checkAll;
    expect(shown(library)).toEqual(["Album 1", "Album 2"]);
    expect(tracksOf(library, "2")).toEqual(["c"]);
    expect(library.artists("name").map(({ title }) => title)).toEqual(["Artist", "Singer"]);
    expect(removed.pollUnsafe()).toBeUndefined();
  }),
);

it.effect("a check that fails isn't tried again while the app is hidden", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.failure = "unreachable";
    yield* library.checkAll;
    yield* library.setForeground(false);
    yield* TestClock.adjust("10 minutes");
    const { reads } = server;
    yield* TestClock.adjust("1 hour");
    expect(server.reads).toBe(reads);
    server.failure = undefined;
    yield* library.setForeground(true);
    yield* until(() => server.reads > reads);
  }),
);
