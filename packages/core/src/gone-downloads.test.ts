import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startBooksAndShows } from "./books-and-shows-library.ts";
import { startCore } from "./core.ts";
import { makePretendCovers } from "./covers.ts";
import type { DownloaderService } from "./downloader.ts";
import { startDownloads } from "./downloads.ts";
import { followGoneDownloads } from "./gone-downloads.ts";
import { startMusicLibrary } from "./music-library.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendDownloader } from "./pretend-downloader.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Album,
  type Book,
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  type Episode,
  type LibraryName,
  MusicSource,
  type MusicSourceService,
  type Playlist,
  type Show,
  SourceFailure,
  type Track,
} from "./sources.ts";
import { SpokenOnDevice } from "./spoken-places.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const playable = { contentType: "audio/mpeg", codec: "mp3" };
const track = (id: string, albumId = "album", libraryId = "songs"): Track => ({
  id,
  title: `Track ${id}`,
  albumId,
  libraryId,
  artist: "Artist",
  artistIds: [],
  durationSeconds: 60,
});
const album = (id: string, libraryId = "songs"): Album => ({
  id,
  title: `Album ${id}`,
  libraryId,
  artist: "Artist",
  artistIds: [],
});
const book = (id: string, libraryId = "novels"): Book => ({
  id,
  title: `Book ${id}`,
  libraryId,
  authors: ["Ana"],
  narrators: [],
  series: [],
  durationSeconds: 60,
  chapters: [],
  formats: [playable],
  updatedAt: 1,
});
const episode = (id: string): Episode => ({
  id,
  title: `Episode ${id}`,
  showId: "sea",
  durationSeconds: 60,
  formats: [playable],
});
const library = (id: string): LibraryName => ({ id, title: id });
const settle = TestClock.adjust("1 second");
const connectedTo = (address: string): SourceStatus => {
  const source = { address, username: "ann" };
  return { source, remembered: source, storageUnavailable: false };
};

/** What the server has, and its mishaps. */
const makeContents = () => ({
  tracks: [track("one"), track("two"), track("three", "other")] as ReadonlyArray<Track>,
  albums: [album("album"), album("other")] as ReadonlyArray<Album>,
  musicLibraries: [library("songs")] as ReadonlyArray<LibraryName>,
  playlists: [
    { id: "mix", title: "Mix", editable: true, trackCount: 1, trackIds: ["three"] },
    { id: "last", title: "Last", editable: true, trackCount: 1, trackIds: ["three"] },
  ] as ReadonlyArray<Playlist>,
  books: [book("tides"), book("dunes")] as ReadonlyArray<Book>,
  bookLibraries: [library("novels")] as ReadonlyArray<LibraryName>,
  episodes: [episode("waves"), episode("foam")] as ReadonlyArray<Episode>,
  /** What it listed but that couldn't be read. */
  unreadable: [] as ReadonlyArray<string | undefined>,
  /** After everything that it still sends. */
  failure: undefined as SourceFailure["reason"] | undefined,
  /** Instead of a playlist that it is asked for. */
  playlistFailure: undefined as SourceFailure["reason"] | undefined,
  /** Playlists that it has but leaves out of the list. */
  unlisted: [] as ReadonlyArray<string>,
  playlistsAsked: [] as Array<string>,
});

/** A phone and its server, which outlast the app. */
const makeDevice = Effect.gen(function* () {
  const { downloader } = yield* makePretendDownloader(100, Infinity);
  const device: Device = {
    storage: yield* makePretendStorage,
    downloader,
    hiddenLibraries: [],
    server: makeContents(),
    files: Effect.map(Effect.orDie(downloader.files), (files) =>
      files.map(({ key }) => key).sort(),
    ),
  };
  return device;
});
interface Device {
  storage: StorageService;
  readonly downloader: DownloaderService;
  hiddenLibraries: ReadonlyArray<string>;
  readonly server: ReturnType<typeof makeContents>;
  /** What is on the phone. */
  readonly files: Effect.Effect<ReadonlyArray<string>>;
}

const openApp = Effect.fnUntraced(function* (device: Device) {
  const scope = yield* Scope.make();
  const app = yield* Effect.gen(function* () {
    const { server, storage } = device;
    const pretendServer = yield* makePretendServerWith([]);
    const signIn = { kind: "password", username: "fixture" } as const;
    const password = Redacted.make("fixture-password");
    const baseMusic = pretendServer.music();
    const baseSpoken = pretendServer.booksAndShows();
    yield* baseMusic.signIn("", { ...signIn, password }, () => Effect.void);
    yield* baseSpoken.signIn("", { ...signIn, password }, () => Effect.void);
    const end = Stream.suspend(() =>
      server.failure ? Stream.fail(new SourceFailure({ reason: server.failure })) : Stream.empty,
    );
    const only = <Part>(part: () => Part) =>
      Stream.concat(Stream.fromEffect(Effect.sync(part)), end);
    const fileOf = (id: string) => ({
      url: Redacted.make(`https://server.test/${id}`),
      durationSeconds: 60,
      ...playable,
    });
    const musicSource: MusicSourceService = {
      ...baseMusic,
      readScan: Effect.sync(() => ({ finishedAt: 1, trackCount: server.tracks.length })),
      readLibrary: only(() => ({
        libraries: server.musicLibraries,
        tracks: server.tracks,
        albums: server.albums,
        artists: [],
        unreadable: server.unreadable,
      })),
      readMusicForHome: Stream.empty,
      readPlaylists: Effect.sync(() => ({
        items: server.playlists
          .filter(({ id }) => !server.unlisted.includes(id))
          .map(({ id, title, editable, trackCount }) => ({
            id,
            title,
            editable,
            trackCount,
          })),
        unreadable: [],
      })),
      readPlaylist: (id) =>
        Effect.suspend(() => {
          server.playlistsAsked.push(id);
          const found = server.playlists.find((one) => one.id === id);
          const reason = server.playlistFailure ?? "missing";
          return found ? Effect.succeed(found) : Effect.fail(new SourceFailure({ reason }));
        }),
      resolveTrack: (id) => Effect.succeed({ files: [fileOf(id)] }),
    };
    const spokenSource: BooksAndShowsSourceService = {
      ...baseSpoken,
      readBooks: () =>
        only(() => ({
          libraries: server.bookLibraries,
          books: server.books,
          authors: [],
          series: [],
          collections: [],
          unchanged: [],
          unreadable: server.unreadable,
          share: 1,
        })),
      readShows: () =>
        only(() => {
          const isRead = ({ id }: Episode) => !server.unreadable.includes(id);
          const show: Show = {
            id: "sea",
            title: "The Sea",
            episodes: server.episodes.filter(isRead),
            episodeCount: server.episodes.length,
            updatedAt: 1,
          };
          return { shows: [show], unchanged: [], unreadable: [], share: 1 };
        }),
      readBooksForHome: Stream.empty,
      readShowsForHome: () => Stream.empty,
      resolveOriginals: ({ id }) => Effect.succeed({ files: [fileOf(id)] }),
      resolveSpoken: ({ id }) => Effect.succeed({ files: [fileOf(id)] }),
    };
    const musicConnection = createStore(() => connectedTo("https://music.test"));
    const spokenConnection = createStore(() => connectedTo("https://books.test"));
    const notices = yield* makeNotices;
    const followed = {
      storage,
      openCovers: () => makePretendCovers,
      settings: createStore(() => ({ hiddenLibraries: device.hiddenLibraries })),
    };
    const music = yield* startMusicLibrary(musicSource, musicConnection, followed);
    const spoken = yield* startBooksAndShows(spokenSource, spokenConnection, followed);
    const downloads = yield* startDownloads(
      {
        storage,
        music: { source: musicSource, connection: musicConnection, storage },
        spoken: { source: spokenSource, connection: spokenConnection, storage },
      },
      device.downloader,
      [playable],
      createStore(() => ({ downloadsOverCellular: false, downloadsLimitGigabytes: 10 })),
      { tell: notices.show, clearNotice: notices.clear },
    );
    const pretend = yield* makePretendPlayer;
    const core = yield* startCore.pipe(
      Effect.provideService(Player, pretend.player),
      Effect.provideService(MusicSource, musicSource),
      Effect.provideService(BooksAndShowsSource, spokenSource),
      Effect.provideService(MusicOnDevice, {
        connection: musicConnection,
        covers: music.covers,
        storage,
        settings: createStore(() => ({ replayGain: "off" as const })),
        notices,
        deviceName: () => "Pixel 9",
        removedTracks: music.removedTracks,
        downloads,
      }),
      Effect.provideService(SpokenOnDevice, {
        connection: spokenConnection,
        library: spoken,
        storage,
        settings: createStore(() => ({
          bookSpeed: 1,
          bookBackSeconds: 15,
          bookForwardSeconds: 30,
          showSpeed: 1,
          showBackSeconds: 15,
          showForwardSeconds: 30,
          goBackOnResume: false,
        })),
        notices,
        downloads,
      }),
    );
    yield* followGoneDownloads(downloads, { music, ...spoken }, core.state);
    yield* settle;
    /** Asks the server for everything. */
    const ask = Effect.all([music.refreshEdits, music.checkAll, spoken.checkAll]);
    return {
      music,
      spoken,
      downloads,
      player: core.commands.player,
      status: () => core.state.getState().player.status,
      notice: () => notices.state.getState().notice,
      listen: (seconds: number) => Effect.andThen(pretend.advance(seconds), settle),
      ask,
      check: Effect.andThen(ask, settle),
      /** With the same account at both servers. */
      signInAgain: Effect.sync(() => {
        for (const connection of [musicConnection, spokenConnection]) {
          const { source: account } = connection.getState();
          connection.setState({ source: undefined });
          connection.setState({ source: account && { ...account } });
        }
      }),
    };
  }).pipe(Scope.provide(scope));
  return { ...app, kill: Scope.close(scope, Exit.void) };
});
type App = Effect.Success<ReturnType<typeof openApp>>;

/** Downloads something of every kind. */
const addAll = Effect.fnUntraced(function* ({ downloads }: App, server: Device["server"]) {
  yield* downloads.add({ kind: "album", id: "album" }, ["one", "two"]);
  yield* downloads.add({ kind: "playlist", id: "mix" }, ["three"]);
  for (const one of [...server.books, ...server.episodes]) yield* downloads.addSpoken(one);
  yield* settle;
});
const all = [
  "book-0-1-dunes",
  "book-0-1-tides",
  "episode-sea~foam",
  "episode-sea~waves",
  "track-one",
  "track-three",
  "track-two",
];

const open = Effect.gen(function* () {
  const device = yield* makeDevice;
  const app = yield* openApp(device);
  yield* addAll(app, device.server);
  expect(yield* device.files).toEqual(all);
  return { device, app };
});

/** The server loses one of each kind for good. */
const loseOneOfEach = (server: Device["server"]) => {
  server.tracks = server.tracks.filter(({ id }) => id !== "one");
  server.playlists = server.playlists.filter(({ id }) => id !== "mix");
  server.books = server.books.filter(({ id }) => id !== "tides");
  server.episodes = server.episodes.filter(({ id }) => id !== "waves");
};
const rest = ["book-0-1-dunes", "episode-sea~foam", "track-two"];

/** The library is damaged, and read again. */
const damageLibrary = Effect.fnUntraced(function* ({ storage }: Device) {
  for (const key of yield* storage.keys("library"))
    yield* storage.write([{ area: "library", key, value: undefined }]);
});

it.effect("removes what the server no longer has, and keeps the rest of an album", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    loseOneOfEach(device.server);
    yield* app.check;
    expect(yield* device.files).toEqual(rest);
    expect(app.downloads.progress({ kind: "album", id: "album" })).toMatchObject({
      finished: 1,
      total: 1,
    });
    expect(app.downloads.progress({ kind: "playlist", id: "mix" })).toBeUndefined();
    expect(app.downloads.progress({ kind: "book", id: "tides" })).toBeUndefined();
    expect(app.notice()).toBeUndefined();
    yield* app.kill;
    const later = yield* openApp(device);
    expect(later.downloads.trackState("one")).toBeUndefined();
    expect(yield* device.files).toEqual(rest);
  }),
);

it.effect("removes the last playlist of all once the server says that it is gone", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.server.playlists = [];
    device.server.playlistFailure = "server-error";
    yield* app.check;
    expect(yield* device.files).toEqual(all);
    device.server.playlistFailure = undefined;
    yield* TestClock.adjust("10 minutes");
    yield* app.check;
    yield* app.downloads.add({ kind: "track", id: "one" }, ["one"]);
    yield* settle;
    expect(yield* device.files).toEqual(all.filter((key) => key !== "track-three"));
  }),
);

for (const [name, gone, play] of [
  ["Track", "track-one", ({ player }: App) => player.playTracks([track("one")], 0)],
  ["Book", "book-0-1-tides", ({ player }: App) => player.playBook("tides")],
  ["Episode", "episode-sea~waves", ({ player }: App) => player.playEpisode("waves")],
] as const) {
  it.effect(`keeps the file of a ${name} until it has stopped playing`, () =>
    Effect.gen(function* () {
      const { device, app } = yield* open;
      yield* play(app);
      yield* app.listen(20);
      loseOneOfEach(device.server);
      yield* app.check;
      expect(app.status()).toBe("playing");
      expect(yield* device.files).toEqual([...rest, gone].sort());
      yield* app.listen(60);
      expect(yield* device.files).toEqual(rest);
    }),
  );
}

for (const [name, mishap] of [
  ["a reply that fails halfway", { tracks: [track("two")], books: [], failure: "server-error" }],
  ["an empty reply", { tracks: [], albums: [], books: [] }],
  ["an item that can't be read", { tracks: [track("two")], books: [], unreadable: [undefined] }],
  [
    "a library that is suddenly empty",
    {
      musicLibraries: [library("songs"), library("more")],
      tracks: [track("four", "more", "more")],
      bookLibraries: [library("novels"), library("more")],
      books: [book("four", "more")],
    },
  ],
] as const) {
  it.effect(`keeps every Download after ${name}, also after a restart`, () =>
    Effect.gen(function* () {
      const { device, app } = yield* open;
      Object.assign(device.server, mishap);
      yield* app.check;
      expect(yield* device.files).toEqual(all);
      yield* app.kill;
      const later = yield* openApp(device);
      yield* later.check;
      expect(yield* device.files).toEqual(all);
    }),
  );

  it.effect(`keeps every Download when a damaged library is rebuilt from ${name}`, () =>
    Effect.gen(function* () {
      const { device, app } = yield* open;
      yield* app.kill;
      yield* damageLibrary(device);
      Object.assign(device.server, mishap);
      const rebuilt = yield* openApp(device);
      yield* rebuilt.check;
      expect(yield* device.files).toEqual(all);
      yield* rebuilt.kill;
      const later = yield* openApp(device);
      expect(yield* device.files).toEqual(all);
      // Once the server is as it was, what it then loses goes.
      Object.assign(device.server, makeContents());
      yield* later.check;
      expect(yield* device.files).toEqual(all);
      loseOneOfEach(device.server);
      yield* later.check;
      expect(yield* device.files).toEqual(rest);
    }),
  );
}

it.effect("keeps what a rebuilt library couldn't read, also after a restart", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.kill;
    yield* damageLibrary(device);
    const { server } = device;
    Object.assign(server, {
      tracks: server.tracks.slice(1),
      books: server.books.slice(1),
      unreadable: ["one", "tides", "waves"],
    });
    const rebuilt = yield* openApp(device);
    yield* rebuilt.check;
    yield* rebuilt.kill;
    yield* openApp(device);
    expect(yield* device.files).toEqual(all);
  }),
);

it.effect(
  "keeps what a damaged part of the library held while the disk of its library is missing",
  () =>
    Effect.gen(function* () {
      const device = yield* makeDevice;
      const { server, storage } = device;
      // Enough of them that they are stored in two parts.
      const more = Array.from({ length: 600 }, (_, index) => `more-${index}`);
      const contents = {
        musicLibraries: [library("songs"), library("more")],
        tracks: [...server.tracks, ...more.map((id) => track(id))],
        bookLibraries: [library("novels"), library("more")],
        books: [...server.books, ...more.map((id) => book(id))],
      };
      Object.assign(server, contents);
      const app = yield* openApp(device);
      yield* app.downloads.add({ kind: "album", id: "album" }, ["one", "two"]);
      for (const one of server.books.slice(0, 2)) yield* app.downloads.addSpoken(one);
      yield* settle;
      const files = ["book-0-1-dunes", "book-0-1-tides", "track-one", "track-two"];
      expect(yield* device.files).toEqual(files);
      yield* app.kill;

      for (const key of ["music/tracks/0", "books/books/0"]) {
        expect(yield* storage.keys("library")).toContain(key);
        yield* storage.write([{ area: "library", key, value: "{" }]);
      }
      server.tracks = [track("four", "more", "more")];
      server.books = [book("four", "more")];
      const rebuilt = yield* openApp(device);
      yield* rebuilt.check;
      expect(yield* device.files).toEqual(files);
      yield* rebuilt.kill;
      const later = yield* openApp(device);
      expect(yield* device.files).toEqual(files);

      Object.assign(server, {
        tracks: [...contents.tracks.slice(1), ...server.tracks],
        books: [...contents.books, ...server.books],
      });
      yield* later.check;
      expect(yield* device.files).toEqual(files.filter((key) => key !== "track-one"));
    }),
);

it.effect("keeps every Download when the library is opened again during a removal", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { downloader, storage } = device;
    let isSlow = false;
    Object.assign(device, {
      storage: {
        ...storage,
        read: (about) =>
          Effect.suspend(() =>
            isSlow && about.area === "library"
              ? Effect.delay(storage.read(about), "1 minute")
              : storage.read(about),
          ),
      },
      downloader: {
        ...downloader,
        remove: (key) =>
          Effect.suspend(() =>
            isSlow ? Effect.delay(downloader.remove(key), "1 minute") : downloader.remove(key),
          ),
      },
    } satisfies Partial<Device>);
    const app = yield* openApp(device);
    yield* addAll(app, device.server);
    yield* app.downloads.add({ kind: "track", id: "three" }, ["three"]);
    isSlow = true;
    // The next removal waits for this one.
    yield* Effect.forkDetach(app.downloads.remove({ kind: "book", id: "dunes" }));
    yield* settle;
    device.server.books = device.server.books.filter(({ id }) => id !== "tides");
    yield* app.check;
    yield* app.signInAgain;
    yield* TestClock.adjust("10 minutes");
    expect(yield* device.files).toEqual(all.filter((key) => !key.startsWith("book-")));
  }),
);

it.effect("asks again about a playlist that the server still had", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const { server } = device;
    server.unlisted = ["mix"];
    yield* app.check;
    expect(yield* device.files).toEqual(all);
    server.playlists = server.playlists.filter(({ id }) => id !== "mix");
    yield* TestClock.adjust("10 minutes");
    yield* app.check;
    expect(yield* device.files).not.toContain("track-three");
  }),
);

it.effect("doesn't ask about a playlist at every change while the server fails", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const { server } = device;
    server.playlists = server.playlists.filter(({ id }) => id !== "mix");
    server.playlistFailure = "server-error";
    yield* app.check;
    server.playlistsAsked.length = 0;
    for (let time = 0; time < 5; time += 1) yield* app.check;
    expect(server.playlistsAsked).not.toContain("mix");
    yield* TestClock.adjust("10 minutes");
    yield* app.check;
    expect(server.playlistsAsked.filter((id) => id === "mix")).toHaveLength(1);
  }),
);

it.effect("removes what went while the library was damaged", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.kill;
    yield* damageLibrary(device);
    loseOneOfEach(device.server);
    yield* openApp(device);
    yield* settle;
    expect(yield* device.files).toEqual(rest);
  }),
);

it.effect("isn't held up by a library that never had anything in it", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    device.server.bookLibraries = [library("novels"), library("papers")];
    device.server.musicLibraries = [library("songs"), library("none")];
    const app = yield* openApp(device);
    yield* addAll(app, device.server);
    loseOneOfEach(device.server);
    yield* app.check;
    expect(yield* device.files).toEqual(rest);
  }),
);

it.effect("keeps the Downloads of a library that the listener hides", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.kill;
    device.server.musicLibraries = [library("songs"), library("more")];
    device.server.tracks = [...device.server.tracks, track("four", "four", "more")];
    device.server.bookLibraries = [library("novels"), library("more")];
    device.server.books = [...device.server.books, book("four", "more")];
    device.hiddenLibraries = [
      JSON.stringify(["music", "https://music.test", "songs"]),
      JSON.stringify(["books-and-shows", "https://books.test", "novels"]),
    ];
    const later = yield* openApp(device);
    yield* later.check;
    expect(later.spoken.books.books("name").map(({ id }) => id)).toEqual(["four"]);
    expect(yield* device.files).toEqual(all);
  }),
);

it.effect("keeps the Tracks of an album that got another ID", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const { server } = device;
    server.albums = [album("renamed"), album("other")];
    server.tracks = [track("one", "renamed"), track("two", "renamed"), track("three", "other")];
    yield* app.check;
    expect(yield* device.files).toEqual(all);
    expect(app.downloads.progress({ kind: "album", id: "album" })).toBeUndefined();
    // The listener can remove each of them.
    yield* app.downloads.remove({ kind: "track", id: "one" });
    expect(yield* device.files).not.toContain("track-one");
  }),
);

it.effect("keeps a Track that the library hasn't heard of yet", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    // Another device queued it just after the server found it.
    yield* app.downloads.add({ kind: "track", id: "new" }, ["new"]);
    yield* settle;
    expect(yield* device.files).toContain("track-new");
    device.server.tracks = [...device.server.tracks, track("new")];
    yield* app.check;
    expect(yield* device.files).toContain("track-new");
  }),
);

it.effect("tries again when a removal can't be saved, and says nothing", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { storage } = device;
    let isFull = false;
    device.storage = {
      ...storage,
      write: (changes) =>
        Effect.suspend(() =>
          isFull && changes.some(({ area }) => area === "downloads")
            ? Effect.fail(new StorageFailure({ reason: "full" }))
            : storage.write(changes),
        ),
    };
    const app = yield* openApp(device);
    yield* addAll(app, device.server);
    isFull = true;
    loseOneOfEach(device.server);
    yield* app.check;
    expect(yield* device.files).toEqual(all);
    expect(app.notice()).toBeUndefined();
    isFull = false;
    yield* TestClock.adjust("2 minutes");
    expect(yield* device.files).toEqual(rest);
  }),
);

it.effect("finishes a removal when it is killed at any step of it", () =>
  Effect.gen(function* () {
    let kills = 0;
    for (let steps = 0; ; steps += 1) {
      const device = yield* makeDevice;
      const { storage, downloader } = device;
      let left = Infinity;
      /** Once the app is killed, nothing reaches the device. */
      const step = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E> =>
        Effect.suspend(() => {
          if (left <= 0) return Effect.never;
          left -= 1;
          return work;
        });
      Object.assign(device, {
        storage: { ...storage, write: (changes) => step(storage.write(changes)) },
        downloader: { ...downloader, remove: (key) => step(downloader.remove(key)) },
      } satisfies Partial<Device>);
      const app = yield* openApp(device);
      yield* addAll(app, device.server);
      loseOneOfEach(device.server);
      left = steps;
      yield* Effect.forkDetach(app.ask);
      // Each gives the app a turn.
      for (let turn = 0; turn < 20; turn += 1) yield* settle;
      const wasKilled = left <= 0;
      yield* Effect.forkDetach(app.kill);

      Object.assign(device, { storage, downloader });
      const later = yield* openApp(device);
      yield* later.check;
      expect(yield* device.files, `after ${steps} steps`).toEqual(rest);
      yield* later.kill;
      if (!wasKilled) break;
      kills += 1;
    }
    expect(kills).toBeGreaterThanOrEqual(8);
  }),
);
