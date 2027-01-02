import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startBooksAndShows } from "./books-and-shows-library.ts";
import { startCore } from "./core.ts";
import { makePretendCovers } from "./covers.ts";
import { makeDiagnostics } from "./diagnostics.ts";
import { DownloadFailure, type DownloaderService } from "./downloader.ts";
import { removeDownloadedFiles, startDownloads } from "./downloads.ts";
import { currentItem } from "./listening.ts";
import { startMusicLibrary } from "./music-library.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { logOperation } from "./observability.ts";
import { Player } from "./player.ts";
import { makePretendDownloader } from "./pretend-downloader.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendSecureStorage, makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import { type SourceDetails, startSourceConnection } from "./source-connection.ts";
import {
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  MusicSource,
  SourceFailure,
  type SaveSourceSession,
  type SourceAccountConnection,
  type SourceSignIn,
  type Track,
} from "./sources.ts";
import { SpokenOnDevice, type SpokenSettings } from "./spoken-places.ts";
import {
  type SecureStorageService,
  SecureStorageFailure,
  type SourceKind,
  StorageFailure,
  type StorageArea,
  type StorageService,
} from "./storage.ts";

const track = (id: string): Track => ({
  id: `song-${id}`,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 600,
});
const album = [track("1"), track("2")];
const otherAlbum = [track("3")];

const credentials = {
  kind: "password" as const,
  username: "fixture",
  password: Redacted.make("fixture-password"),
};
const accounts = {
  music: { address: "https://music.test", username: "ann" },
  "books-and-shows": { address: "https://books.test", username: "ben" },
} as const;
const areas: ReadonlyArray<StorageArea> = [
  "library",
  "places",
  "pending-edits",
  "downloads",
  "settings",
  "diagnostics",
];
const readAddress = (href: string) => ({
  href,
  protocol: "https:",
  hostname: "test",
  username: "",
  password: "",
});
const settle = TestClock.adjust("1 second");

/** Everything that a device stores, by area and key. */
const contents = Effect.fnUntraced(function* (storage: StorageService) {
  const found = new Map<string, string>();
  for (const area of areas)
    for (const key of yield* storage.keys(area))
      found.set(`${area}/${key}`, (yield* storage.read({ area, key })) ?? "");
  return found;
});

/** The app as each client starts it, signed in to both Sources unless they are remembered. */
const openApp = Effect.fnUntraced(function* (
  server: Effect.Success<ReturnType<typeof makePretendServerWith>>,
  storage: StorageService,
  secure: SecureStorageService,
  signsIn = true,
  /** Outlasts the app if it is given. */
  phone?: DownloaderService,
) {
  const names: Record<SourceKind, string> = { music: "ann", "books-and-shows": "ben" };
  const problems = new Map<SourceKind, SourceFailure["reason"]>();
  const checkOf = (kind: SourceKind) =>
    Effect.suspend(() => {
      const reason = problems.get(kind);
      return reason ? Effect.fail(new SourceFailure({ reason })) : Effect.void;
    });
  const musicSource = {
    ...server.music(),
    accountName: () => names.music,
    checkReachability: checkOf("music"),
  };
  const books = server.booksAndShows();
  const spokenSource: BooksAndShowsSourceService & SourceAccountConnection = {
    ...books,
    signIn: (address: string, _credentials: SourceSignIn, save: SaveSourceSession) => {
      renew = save;
      return books.signIn(address, credentials, save);
    },
    accountName: () => names["books-and-shows"],
    checkReachability: checkOf("books-and-shows"),
  };
  const downloader = phone ?? (yield* makePretendDownloader(100, 1000)).downloader;
  const diagnostics = yield* makeDiagnostics;
  const removedCovers: Array<SourceKind> = [];
  const covers = { areStuck: false };
  let renew: SaveSourceSession | undefined;
  const persistence = {
    device: secure,
    localStatus: storage,
    removeRest: (removed: SourceKind, isRemoved: () => boolean) =>
      Effect.andThen(
        Effect.suspend(() => {
          if (covers.areStuck) return Effect.fail(new StorageFailure({ reason: "unavailable" }));
          removedCovers.push(removed);
          return Effect.void;
        }),
        Effect.andThen(
          removeDownloadedFiles(downloader, removed),
          diagnostics.forgetSource(removed, isRemoved),
        ),
      ),
  };
  const music = yield* startSourceConnection("music", musicSource, readAddress, persistence);
  const spoken = yield* startSourceConnection(
    "books-and-shows",
    spokenSource,
    readAddress,
    persistence,
  );
  yield* diagnostics.open(storage, () => []);
  const signIn = (kind: SourceKind, replaces?: SourceDetails) =>
    (kind === "music" ? music : spoken).signIn(
      accounts[kind].address,
      credentials,
      undefined,
      replaces,
    );
  if (signsIn && !music.state.getState().source) yield* signIn("music");
  if (signsIn && !spoken.state.getState().source) yield* signIn("books-and-shows");

  const notices = yield* makeNotices;
  const settings = createStore<SpokenSettings & Pick<Settings, "replayGain" | "hiddenLibraries">>(
    () => ({
      hiddenLibraries: [],
      replayGain: "automatic",
      bookSpeed: 1,
      bookBackSeconds: 15,
      bookForwardSeconds: 30,
      showSpeed: 1,
      showBackSeconds: 15,
      showForwardSeconds: 30,
      goBackOnResume: true,
    }),
  );
  const musicLibrary = yield* startMusicLibrary(musicSource, music.state, {
    storage: music.storage,
    openCovers: () => makePretendCovers,
    settings,
    tell: notices.show,
    clearNotice: notices.clear,
    reportPending: music.reportPending,
  });
  const booksAndShows = yield* startBooksAndShows(spokenSource, spoken.state, {
    storage: spoken.storage,
    openCovers: () => makePretendCovers,
    settings,
  });
  const pretend = yield* makePretendPlayer;
  const downloads = yield* startDownloads(
    {
      storage,
      music: { source: musicSource, connection: music.state, storage: music.storage },
      spoken: { source: spokenSource, connection: spoken.state, storage: spoken.storage },
    },
    downloader,
    [{ contentType: "audio/flac" }],
    createStore(() => ({ downloadsOverCellular: false, downloadsLimitGigabytes: 10 })),
  );
  const core = yield* startCore.pipe(
    Effect.provideService(Player, pretend.player),
    Effect.provideService(MusicSource, musicSource),
    Effect.provideService(BooksAndShowsSource, spokenSource),
    Effect.provideService(MusicOnDevice, {
      connection: music.state,
      covers: musicLibrary.covers,
      storage: music.storage,
      settings,
      notices,
      deviceName: () => "Pixel 9",
      ...(musicLibrary.plays && { plays: musicLibrary.plays }),
      removedTracks: musicLibrary.removedTracks,
    }),
    Effect.provideService(SpokenOnDevice, {
      connection: spoken.state,
      library: booksAndShows,
      refreshProgress: booksAndShows.refresh,
      reportPending: spoken.reportPending,
      storage: spoken.storage,
      settings,
      notices,
    }),
  );
  yield* settle;
  return {
    music,
    spoken,
    musicLibrary,
    booksAndShows,
    core,
    downloads,
    files: Effect.map(downloader.files, (files) => files.map(({ key }) => key)),
    notices,
    removedCovers,
    covers,
    /** The server gives a new session, as it does again and again. */
    renewSession: Effect.suspend(() =>
      renew ? Effect.ignore(renew(Redacted.make("renewed"))) : Effect.void,
    ),
    player: pretend.player,
    problems,
    names,
    signIn,
    fail: pretend.fail,
    advance: pretend.advance,
    entries: () => diagnostics.state.getState().entries,
    note: <A, E>(work: Effect.Effect<A, E>) =>
      Effect.andThen(diagnostics.record(Effect.exit(work)), settle),
    now: () => {
      const state = core.state.getState();
      return `${currentItem(state)?.id} ${state.player.status}`;
    },
    notice: () => notices.state.getState().notice,
  };
});
type App = Effect.Success<ReturnType<typeof openApp>>;

const open = Effect.gen(function* () {
  const server = yield* makePretendServerWith([...album, ...otherAlbum]);
  const storage = yield* makePretendStorage;
  const secure = yield* makePretendSecureStorage;
  return { server, storage, secure, app: yield* openApp(server, storage, secure) };
});

/** Leaves something of every kind on the device, about both Sources. */
const useBoth = Effect.fnUntraced(function* (app: App) {
  const { player, upNext } = app.core.commands;
  yield* player.playAlbum(otherAlbum, 0);
  yield* player.playAlbum(album, 0);
  yield* app.advance(310);
  yield* player.playEpisode("episode");
  yield* player.setSpeed(1.5);
  yield* player.setAutoPlay("show", false);
  yield* player.playBook("book");
  yield* app.advance(20);
  yield* player.saveBookmark({ bookId: "book", positionSeconds: 5, title: "Here" });
  yield* upNext({
    kind: "add",
    episode: { id: "episode", showId: "show", libraryId: "shows" },
    at: "last",
  });
  yield* app.musicLibrary.favourites?.set({ kind: "track", id: "song-1" }, true) ?? Effect.void;
  yield* app.downloads.add({ kind: "track", id: "song-1" }, ["song-1"]);
  const book = app.booksAndShows.books.book("book");
  const episode = app.booksAndShows.shows.episode("episode");
  if (!book || !episode) return yield* Effect.die("The pretend server has both.");
  yield* app.downloads.addSpoken(book);
  yield* app.downloads.addSpoken(episode);
  yield* app.downloads.setAutomatic("show", true);
  for (const source of ["music", "books-and-shows"] as const)
    yield* app.note(
      Effect.annotateLogs(
        logOperation("server.made-up", Effect.fail(new SourceFailure({ reason: "unreachable" }))),
        { source },
      ),
    );
  yield* app.note(
    logOperation("command.queue.share", Effect.fail(new SourceFailure({ reason: "offline" }))),
  );
  yield* settle;
});

const isAbout: Record<SourceKind, RegExp> = {
  music: /music|ann\b|song-|album|favourites|playlist|navidrome|"queue/u,
  "books-and-shows": /books|ben\b|episode|bookmark|up-next|audiobookshelf|shows/u,
};

for (const [kind, other] of [
  ["music", "books-and-shows"],
  ["books-and-shows", "music"],
] as const) {
  it.effect(`disconnecting ${kind} leaves nothing of it and all of the other`, () =>
    Effect.gen(function* () {
      const { app, storage, secure } = yield* open;
      yield* useBoth(app);
      const files = {
        music: ["track-song-1"],
        "books-and-shows": ["book-0-2-book", "book-1-2-book", "episode-show~episode"],
      };
      expect(Array.from(yield* app.files).sort()).toEqual([
        ...files["books-and-shows"],
        ...files.music,
      ]);
      expect(app.downloads.countOf(kind)).toBe(kind === "music" ? 1 : 2);
      const before = yield* contents(storage);
      const mine = Array.from(before.keys()).filter((key) => isAbout[kind].test(key));
      expect(mine.length).toBeGreaterThan(5);

      for (const operation of [
        "command.downloads.add",
        "download.remove",
        "notice.download-unsaved",
      ])
        yield* app.note(
          Effect.annotateLogs(
            logOperation(operation, Effect.fail(new StorageFailure({ reason: "unavailable" }))),
            { source: "music" },
          ),
        );
      yield* kind === "music" ? app.music.disconnect : app.spoken.disconnect;
      // By the time that the listener hears that it is done.
      expect(yield* app.files).toEqual(files[other]);
      // Whatever was still going on ends, and time passes.
      yield* TestClock.adjust("10 minutes");
      const after = yield* contents(storage);
      for (const [key, value] of after) {
        expect(key).not.toMatch(isAbout[kind]);
        expect(value, key).not.toMatch(isAbout[kind]);
      }
      expect(yield* secure.read(kind)).toBeUndefined();
      expect(app.removedCovers).toEqual([kind]);
      expect(yield* app.files).toEqual(files[other]);
      expect(app.entries().some(({ source }) => source === kind)).toBe(false);
      expect(app.entries().filter(({ operation }) => /download/u.test(operation))).toHaveLength(
        kind === "music" ? 0 : 3,
      );

      const kept = Array.from(before.keys()).filter((key) => isAbout[other].test(key));
      expect(kept.length).toBeGreaterThan(5);
      expect(Array.from(after.keys())).toEqual(expect.arrayContaining(kept));
      expect(yield* secure.read(other)).toBeDefined();
      expect(app.entries().some(({ source }) => source === other)).toBe(true);
    }).pipe(Effect.scoped),
  );
}

it.effect("the other Medium goes on playing, and its account keeps everything", () =>
  Effect.gen(function* () {
    const { app } = yield* open;
    yield* useBoth(app);
    expect(app.now()).toBe("book playing");
    yield* app.music.disconnect;
    yield* settle;
    expect(app.now()).toBe("book playing");
    expect(app.core.state.getState().parked).toMatchObject([{ medium: "podcast" }]);
    expect(app.musicLibrary.albums("name")).toEqual([]);
    expect(app.booksAndShows.books.books("name")).toHaveLength(1);
  }).pipe(Effect.scoped),
);

it.effect("disconnecting what is playing stops it, and shows what was Parked, paused", () =>
  Effect.gen(function* () {
    const { app } = yield* open;
    yield* useBoth(app);
    yield* app.spoken.disconnect;
    yield* settle;
    expect(app.now()).toBe("song-1 paused");
    expect(app.core.state.getState().parked).toEqual([]);
    expect((yield* app.player.snapshot).item?.id).toBe("song-1");
    yield* app.music.disconnect;
    yield* settle;
    expect(app.core.state.getState().player.item).toBeUndefined();
    // The lock screen and the media keys show what the player has.
    expect((yield* app.player.snapshot).item).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("the same account starts empty after Disconnect, also once the app starts again", () =>
  Effect.gen(function* () {
    const { app, server, storage, secure } = yield* open;
    yield* useBoth(app);
    yield* app.music.disconnect;
    yield* app.spoken.disconnect;
    yield* app.signIn("music");
    yield* app.signIn("books-and-shows");
    yield* settle;
    // The Queue comes from the server, which keeps its own copy. Only this device had the rest.
    expect(app.now()).toBe("song-1 paused");
    expect(yield* storage.keys("places")).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/recent|speeds|auto-play/u)]),
    );
    // Whatever is stored from now on is kept again.
    yield* app.core.commands.player.playAlbum(otherAlbum, 0);
    yield* settle;
    const next = yield* openApp(server, storage, secure);
    expect(next.now()).toBe("song-3 paused");
  }).pipe(Effect.scoped),
);

it.effect("a device that can't remove keeps the account, so that it can be tried again", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServerWith([...album, ...otherAlbum]);
    const storage = yield* makePretendStorage;
    const secure = yield* makePretendSecureStorage;
    let broken: "storage" | "credentials" | undefined;
    const app = yield* openApp(
      server,
      {
        ...storage,
        write: (changes) =>
          Effect.suspend(() =>
            broken === "storage"
              ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
              : storage.write(changes),
          ),
      },
      {
        ...secure,
        write: (kind, value) =>
          Effect.suspend(() =>
            broken === "credentials"
              ? Effect.fail(new SecureStorageFailure({ reason: "unavailable" }))
              : secure.write(kind, value),
          ),
      },
    );
    yield* useBoth(app);
    broken = "storage";
    expect(yield* Effect.flip(app.spoken.disconnect)).toMatchObject({ reason: "removal-failed" });
    // Nothing was removed, so nothing stops.
    expect(app.now()).toBe("book playing");
    expect(app.spoken.state.getState().source).toEqual(accounts["books-and-shows"]);

    broken = "credentials";
    expect(yield* Effect.flip(app.spoken.disconnect)).toMatchObject({ reason: "removal-failed" });
    yield* settle;
    expect(app.spoken.state.getState().source).toBeUndefined();
    expect(app.spoken.state.getState().remembered).toEqual(accounts["books-and-shows"]);

    // Settings still has it, also while no other Source is connected.
    expect(app.spoken.state.getState().reachability?.failure).toBe("sign-in-required");

    broken = undefined;
    app.covers.areStuck = true;
    expect(yield* Effect.flip(app.spoken.disconnect)).toMatchObject({ reason: "removal-failed" });
    expect(app.spoken.state.getState().remembered).toEqual(accounts["books-and-shows"]);

    app.covers.areStuck = false;
    yield* app.spoken.disconnect;
    expect(app.spoken.state.getState().remembered).toBeUndefined();
    expect(yield* secure.read("books-and-shows")).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("another account asks first, and then takes the place of the old one", () =>
  Effect.gen(function* () {
    const { app, storage, secure } = yield* open;
    yield* useBoth(app);
    app.problems.set("music", "sign-in-required");
    yield* TestClock.adjust("2 minutes");
    expect(app.music.state.getState().source).toBeUndefined();
    app.problems.clear();
    app.names.music = "cleo";
    const before = yield* contents(storage);
    expect(yield* Effect.flip(app.signIn("music"))).toMatchObject({
      reason: "replacement-confirmation-required",
    });
    expect(yield* contents(storage)).toEqual(before);
    expect(app.music.state.getState().remembered).toEqual(accounts.music);
    // Agreeing to lose some other account's data isn't enough.
    expect(
      yield* Effect.flip(app.signIn("music", { address: "https://music.test", username: "dan" })),
    ).toMatchObject({ reason: "replacement-confirmation-required" });

    yield* app.signIn("music", accounts.music);
    yield* TestClock.adjust("10 minutes");
    for (const [key, value] of yield* contents(storage)) {
      expect(key).not.toMatch(/\bann\b/u);
      expect(value, key).not.toMatch(/\bann\b/u);
    }
    expect(app.removedCovers).toEqual(["music"]);
    expect(app.downloads.countOf("music")).toBe(0);
    expect(yield* app.files).toEqual(["book-0-2-book", "book-1-2-book", "episode-show~episode"]);
    expect(yield* secure.read("music")).toBeDefined();
    expect(app.music.state.getState().source?.username).toBe("cleo");
    expect(app.core.state.getState().parked).toMatchObject([{ medium: "podcast" }]);
    expect(app.now()).toBe("book playing");
  }).pipe(Effect.scoped),
);

it.effect("the same account keeps everything, and what the rejection stopped can go on", () =>
  Effect.gen(function* () {
    const { app, storage } = yield* open;
    yield* useBoth(app);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.advance(40);
    app.problems.set("music", "sign-in-required");
    yield* app.fail("sign-in-required");
    yield* TestClock.adjust("2 minutes");
    expect(app.now()).toBe("song-2 failed");
    expect(app.music.state.getState().reachability?.failure).toBe("sign-in-required");
    const before = Array.from((yield* contents(storage)).keys());
    const files = yield* app.files;
    expect(files).toContain("track-song-1");

    app.problems.clear();
    yield* app.signIn("music");
    yield* settle;
    expect(app.removedCovers).toEqual([]);
    expect(Array.from((yield* contents(storage)).keys())).toEqual(expect.arrayContaining(before));
    expect(yield* app.files).toEqual(files);
    expect(app.downloads.trackState("song-1")).toBe("downloaded");
    // It doesn't start by itself.
    expect(app.now()).toBe("song-2 failed");
    const notice = app.notice();
    expect(notice).toMatchObject({ type: "resume-offered", medium: "music", title: "Track 2" });
    if (notice?.type === "resume-offered") yield* notice.action;
    yield* settle;
    expect(app.now()).toBe("song-2 playing");
    expect(app.core.state.getState().player.positionSeconds).toBe(40);
    expect(app.notice()).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("what plays goes on after a rejection, and an unreachable server isn't one", () =>
  Effect.gen(function* () {
    const { app } = yield* open;
    yield* useBoth(app);
    app.problems.set("books-and-shows", "unreachable");
    yield* TestClock.adjust("5 minutes");
    expect(app.spoken.state.getState()).toMatchObject({
      source: accounts["books-and-shows"],
      reachability: { failure: "unreachable" },
    });
    app.problems.set("books-and-shows", "sign-in-required");
    yield* TestClock.adjust("5 minutes");
    expect(app.spoken.state.getState().reachability?.failure).toBe("sign-in-required");
    expect(app.now()).toBe("book playing");
    app.problems.clear();
    yield* app.signIn("books-and-shows");
    yield* settle;
    expect(app.now()).toBe("book playing");
    expect(app.notice()).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("what was still under way when a Source was disconnected leaves nothing behind", () =>
  Effect.gen(function* () {
    const { app, secure } = yield* open;
    yield* useBoth(app);
    yield* app.renewSession;
    yield* app.spoken.disconnect;
    yield* app.renewSession;
    expect(yield* secure.read("books-and-shows")).toBeUndefined();

    const late = (source: SourceKind) =>
      app.note(
        Effect.annotateLogs(
          logOperation("server.late", Effect.fail(new SourceFailure({ reason: "unreachable" }))),
          { source },
        ),
      );
    yield* late("books-and-shows");
    yield* late("music");
    const lateEntries = () =>
      app
        .entries()
        .flatMap(({ operation, source }) => (operation === "server.late" ? [source] : []));
    expect(lateEntries()).toEqual(["music"]);
    // Once it is connected again, its problems count again.
    yield* app.signIn("books-and-shows");
    yield* late("books-and-shows");
    expect(lateEntries()).toEqual(["music", "books-and-shows"]);
  }).pipe(Effect.scoped),
);

it.effect("an account whose sign-in can't be read is still remembered", () =>
  Effect.gen(function* () {
    const { server, storage, secure } = yield* open;
    const app = yield* openApp(
      server,
      storage,
      {
        ...secure,
        read: () => Effect.fail(new SecureStorageFailure({ reason: "unavailable" })),
      },
      false,
    );
    expect(app.music.state.getState().remembered).toEqual(accounts.music);
  }).pipe(Effect.scoped),
);

/** A phone whose files outlast the app. */
const openWithPhone = Effect.fnUntraced(function* (
  change: (downloader: DownloaderService) => Partial<DownloaderService>,
) {
  const server = yield* makePretendServerWith([...album, ...otherAlbum]);
  const storage = yield* makePretendStorage;
  const secure = yield* makePretendSecureStorage;
  const { downloader } = yield* makePretendDownloader(100, 1000);
  const phone = { ...downloader, ...change(downloader) };
  const app = yield* openApp(server, storage, secure, true, phone);
  return { server, storage, secure, downloader, app };
});

it.effect("a file that was under way when its Source was disconnected leaves nothing behind", () =>
  Effect.gen(function* () {
    const { app } = yield* openWithPhone((downloader) => ({
      transfer: (key, file) =>
        key.startsWith("track-")
          ? // What is still on its way is written after the files were removed.
            Effect.andThen(Effect.ignore(downloader.transfer(key, file)), Effect.never).pipe(
              Effect.onInterrupt(() => Effect.ignore(downloader.transfer(key, file))),
            )
          : downloader.transfer(key, file),
    }));
    yield* app.downloads.add({ kind: "album", id: "album" }, ["song-1", "song-2"]);
    yield* settle;
    expect(yield* app.files).toEqual(["track-song-1"]);
    yield* app.music.disconnect;
    yield* settle;
    expect(yield* app.files).toEqual([]);
    expect(app.downloads.countOf("music")).toBe(0);
  }).pipe(Effect.scoped),
);

it.effect("says when Downloads can't be removed, and removes them at the next try", () =>
  Effect.gen(function* () {
    let isStuck = true;
    const { app } = yield* openWithPhone(({ remove }) => ({
      remove: (key) =>
        Effect.suspend(() =>
          isStuck ? Effect.fail(new DownloadFailure({ reason: "unavailable" })) : remove(key),
        ),
    }));
    yield* useBoth(app);
    expect(yield* Effect.flip(app.music.disconnect)).toMatchObject({ reason: "removal-failed" });
    expect(app.music.state.getState().remembered).toEqual(accounts.music);
    isStuck = false;
    yield* app.music.disconnect;
    yield* settle;
    expect(yield* app.files).not.toContain("track-song-1");
    expect(app.music.state.getState().remembered).toBeUndefined();
  }).pipe(Effect.scoped),
);

for (const [name, prepare, leave] of [
  ["Disconnect", () => Effect.void, (app: App) => app.music.disconnect],
  [
    "replacing the account",
    Effect.fnUntraced(function* (app: App) {
      app.problems.set("music", "sign-in-required");
      yield* TestClock.adjust("2 minutes");
      app.problems.clear();
      app.names.music = "cleo";
    }),
    (app: App) => app.signIn("music", accounts.music),
  ],
] as const) {
  it.effect(`leaves no file without its Download when it is killed at any step of ${name}`, () =>
    Effect.gen(function* () {
      let kills = 0;
      for (let steps = 0; ; steps += 1) {
        const server = yield* makePretendServerWith([...album, ...otherAlbum]);
        const storage = yield* makePretendStorage;
        const secure = yield* makePretendSecureStorage;
        const { downloader } = yield* makePretendDownloader(100, 1000);
        let left = Infinity;
        /** Once the app is killed, nothing reaches the device. */
        const step = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E> =>
          Effect.suspend(() => {
            if (left <= 0) return Effect.never;
            left -= 1;
            return work;
          });
        const scope = yield* Scope.make();
        const app = yield* openApp(
          server,
          { ...storage, write: (changes) => step(storage.write(changes)) },
          { ...secure, write: (kind, value) => step(secure.write(kind, value)) },
          true,
          { ...downloader, remove: (key) => step(downloader.remove(key)) },
        ).pipe(Scope.provide(scope));
        yield* app.downloads.add({ kind: "album", id: "album" }, ["song-1", "song-2"]);
        yield* app.downloads.add({ kind: "track", id: "song-3" }, ["song-3"]);
        yield* settle;
        expect(yield* app.files).toHaveLength(3);
        yield* prepare(app);
        left = steps;
        const disconnecting = yield* Effect.forkDetach(leave(app));
        for (let turn = 0; turn < 5; turn += 1) yield* settle;
        const isDone = disconnecting.pollUnsafe() !== undefined;
        yield* Effect.forkDetach(Scope.close(scope, Exit.void));

        const later = yield* openApp(server, storage, secure, false, downloader);
        yield* settle;
        // All of it is still there, or none of it.
        const count = later.downloads.countOf("music");
        expect([0, 2]).toContain(count);
        expect(yield* later.files, `after ${steps} steps`).toHaveLength(count === 0 ? 0 : 3);
        if (isDone) break;
        kills += 1;
      }
      expect(kills).toBeGreaterThanOrEqual(5);
    }).pipe(Effect.scoped),
  );
}
