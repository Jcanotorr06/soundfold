import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { SpokenOnDevice, type SpokenSettings } from "./spoken-places.ts";
import { type KeptProgress, makeBookViews, progressId } from "./book-views.ts";
import { startCore } from "./core.ts";
import { placeToRecover, playerCover } from "./listening.ts";
import type { RemovedTracks } from "./music-library.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer, makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import { makeShowViews } from "./show-views.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import {
  type Book,
  type BookBookmark,
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  type Episode,
  MusicSource,
  type MusicSourceService,
  type Show,
  SourceFailure,
  type Track,
} from "./sources.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const book = (id: string, more: Partial<Book> = {}): Book => ({
  id,
  title: `Book ${id}`,
  authors: ["Author"],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [
    { title: "One", startSeconds: 0 },
    { title: "Two", startSeconds: 1200 },
    { title: "Three", startSeconds: 2400 },
  ],
  updatedAt: 1,
  ...more,
});
const shelf = [book("tides"), book("light")];

const episode = (id: string, showId: string, publishedAt?: number): Episode => ({
  id,
  title: `Episode ${id}`,
  showId,
  durationSeconds: 1800,
  ...(publishedAt === undefined ? {} : { publishedAt }),
});
const showOf = (id: string, episodeIds: ReadonlyArray<string>): Show => ({
  id,
  title: `Show ${id}`,
  coverId: id,
  episodes: episodeIds.map((episodeId) => episode(episodeId, id)),
  episodeCount: episodeIds.length,
  updatedAt: 1,
});
const feeds = [showOf("signal", ["pilot", "tenth"]), showOf("tide", ["slack"])];

const ids = (items: ReadonlyArray<{ readonly id: string }>) => items.map(({ id }) => id);

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
});
const album = [track("1"), track("2"), track("3")];

const account = { address: "https://home.example", username: "Émile" };
const MINUTE = 60_000;

/** The app, from when it opens. Give it the storage of an earlier one to restart it. */
const openApp = Effect.fnUntraced(function* (
  storage: StorageService,
  {
    owner = account,
    progress = new Map<string, KeptProgress>(),
    books = shelf,
    feeds: heldShows = feeds,
    progressSource,
    bookmarkSource,
    upNextSource,
    musicSource,
    gone = new Set(),
  }: {
    readonly owner?: SourceDetails;
    /** What the server last said about each Book. */
    readonly progress?: ReadonlyMap<string, KeptProgress>;
    readonly books?: ReadonlyArray<Book>;
    readonly feeds?: ReadonlyArray<Show>;
    readonly progressSource?: Pick<BooksAndShowsSourceService, "readProgress" | "saveProgress"> &
      Partial<Pick<BooksAndShowsSourceService, "dismiss">>;
    readonly bookmarkSource?: Pick<
      BooksAndShowsSourceService,
      "readAllBookmarks" | "saveBookmark" | "removeBookmark"
    >;
    readonly upNextSource?: Pick<BooksAndShowsSourceService, "readUpNext" | "changeUpNext">;
    readonly musicSource?: MusicSourceService;
    /** The Books and Episodes that the server no longer has. */
    readonly gone?: ReadonlySet<string>;
  } = {},
) {
  const connection = createStore<SourceStatus>(() => ({
    source: owner,
    storageUnavailable: false,
  }));
  const removed = yield* Queue.unbounded<RemovedTracks>();
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const settings = createStore<SpokenSettings & Pick<Settings, "replayGain">>(() => ({
    replayGain: "automatic",
    bookSpeed: 1,
    bookBackSeconds: 15,
    bookForwardSeconds: 30,
    showSpeed: 1,
    showBackSeconds: 15,
    showForwardSeconds: 30,
    goBackOnResume: true,
  }));
  const media = { files: [{ url: Redacted.make("fixture://file"), durationSeconds: 60 }] } as const;
  const shows = makeShowViews(
    {
      shows: { all: () => [...heldShows], get: (id) => heldShows.find((show) => show.id === id) },
      progress: {
        all: () => Array.from(progress.values()),
        get: (id) => Array.from(progress.values()).find((one) => one.id === id),
      },
    },
    () => 0,
  );
  const nothing = { all: () => [], get: () => undefined };
  const bookViews = makeBookViews({
    books: { all: () => [...books], get: (id) => books.find((one) => one.id === id) },
    authors: nothing,
    series: nothing,
    collections: nothing,
    progress: nothing,
  });
  const covers = { shown: () => undefined, load: () => Effect.succeed("device://cover") };
  /** Says that the library has something new, such as another progress. */
  const library = createStore(() => ({ version: 0 }));
  const finished = yield* PubSub.unbounded<string>();
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, {
      ...musicSource,
      resolveTrack: () => Effect.succeed(media),
    }),
    Effect.provideService(BooksAndShowsSource, {
      ...progressSource,
      ...bookmarkSource,
      ...upNextSource,
      resolveSpoken: () => Effect.succeed(media),
    }),
    Effect.provideService(MusicOnDevice, {
      connection,
      covers,
      storage,
      settings,
      notices,
      deviceName: () => "Pixel 9",
      removedTracks: Stream.fromQueue(removed),
    }),
    Effect.provideService(SpokenOnDevice, {
      connection,
      library: {
        books: {
          state: library,
          covers,
          book: (id) => (gone.has(id) ? undefined : bookViews.book(id)),
          isGone: (id) => gone.has(id),
          nextInSeries: bookViews.nextInSeries,
          progress: (id) => progress.get(id),
        },
        shows: {
          ...shows,
          state: library,
          episode: (id) => (gone.has(id) ? undefined : shows.episode(id)),
          isGone: ({ id }) => gone.has(id),
          followPlaces: shows.setPlaces,
          finished: Stream.fromPubSub(finished),
        },
      },
      storage,
      settings,
      notices,
      bookmarkTitle: () => "From the notification",
    }),
  );
  /** Plays for so many seconds, as time also passes. */
  const listen = Effect.fnUntraced(function* (seconds: number) {
    for (let second = 0; second < seconds; second += 1) {
      yield* TestClock.adjust(1000);
      yield* device.advance(1);
      yield* TestClock.adjust(0);
    }
  });
  return {
    ...device,
    ...core.commands.player,
    bookmarks: core.bookmarks,
    upNext: core.upNext,
    editUpNext: core.commands.upNext,
    shows,
    library,
    /** The server says that an Episode is finished. */
    tellFinished: (id: string) => Effect.andThen(PubSub.publish(finished, id), TestClock.adjust(0)),
    listen,
    /** The server no longer has them. */
    removeTracks: (...trackIds: ReadonlyArray<string>) =>
      Effect.andThen(
        Queue.offer(removed, { owner, trackIds: new Set(trackIds) }),
        TestClock.adjust(0),
      ),
    connection,
    settings,
    notices,
    notice: () => notices.state.getState().notice,
    state: core.state.getState,
    subscribe: core.state.subscribe,
    settle: TestClock.adjust(0),
  };
});

/** An app that is never closed, because closing it is another thing than killing it. */
const openToKill = (...options: Parameters<typeof openApp>) =>
  openApp(...options).pipe(Scope.provide(Scope.makeUnsafe()));

it.effect("Audiobookshelf gets the current Book's Place while it plays and on pause", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage, { progressSource: source });
    const read = source.readProgress({ kind: "book", id: "tides" });
    yield* app.playBook("tides");
    yield* app.listen(5);
    expect(yield* read).toMatchObject({ positionSeconds: 5, finished: false });
    yield* app.listen(2);
    yield* app.pause;
    yield* app.settle;
    expect(yield* read).toMatchObject({ positionSeconds: 7, finished: false });
  }),
);

const signIn = (source: ReturnType<Effect.Success<typeof makePretendServer>["booksAndShows"]>) =>
  source.signIn(
    account.address,
    { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
    () => Effect.void,
  );

it.effect("unsent Book progress reaches Audiobookshelf after an app was killed", () =>
  Effect.gen(function* () {
    const offlineServer = yield* makePretendServer;
    const offline = offlineServer.booksAndShows();
    yield* signIn(offline);
    const storage = yield* makePretendStorage;
    const before = yield* openToKill(storage, { progressSource: offline });
    yield* before.playBook("tides");
    yield* offlineServer.setOnline(false);
    yield* before.listen(7);
    yield* before.pause;
    yield* before.settle;

    const online = (yield* makePretendServer).booksAndShows();
    yield* signIn(online);
    const sent = yield* Deferred.make<void>();
    const after = yield* openApp(storage, {
      progressSource: {
        readProgress: online.readProgress,
        saveProgress: (item, progress) =>
          online
            .saveProgress(item, progress)
            .pipe(Effect.andThen(Deferred.succeed(sent, undefined)), Effect.asVoid),
      },
    });
    yield* Deferred.await(sent);
    expect(after.state().player).toMatchObject({ status: "paused", positionSeconds: 7 });
    expect(yield* online.readProgress({ kind: "book", id: "tides" })).toMatchObject({
      positionSeconds: 7,
      finished: false,
    });
  }),
);

it.effect(
  "a lost reply to an earlier save leaves the latest Place ready to send after restart",
  () =>
    Effect.gen(function* () {
      const server = yield* makePretendServer;
      const source = server.booksAndShows();
      yield* signIn(source);
      const storage = yield* makePretendStorage;
      const lostReply = yield* Deferred.make<void>();
      const unreachable = new SourceFailure({ reason: "unreachable" });
      const before = yield* openToKill(storage, {
        progressSource: {
          readProgress: (item) =>
            Effect.flatMap(Deferred.isDone(lostReply), (lost) =>
              lost ? Effect.fail(unreachable) : source.readProgress(item),
            ),
          saveProgress: (item, progress) =>
            source
              .saveProgress(item, progress)
              .pipe(
                Effect.andThen(Deferred.succeed(lostReply, undefined)),
                Effect.andThen(Effect.fail(unreachable)),
              ),
        },
      });
      yield* before.playBook("tides");
      yield* before.listen(5);
      yield* Deferred.await(lostReply);
      yield* before.listen(2);
      yield* before.pause;
      yield* before.settle;

      const read = source.readProgress({ kind: "book", id: "tides" });
      expect(yield* read).toMatchObject({ positionSeconds: 5 });
      const sent = yield* Deferred.make<void>();
      yield* openApp(storage, {
        progressSource: {
          readProgress: source.readProgress,
          saveProgress: (item, progress) =>
            source
              .saveProgress(item, progress)
              .pipe(Effect.andThen(Deferred.succeed(sent, undefined)), Effect.asVoid),
        },
      });
      yield* Deferred.await(sent);
      expect(yield* read).toMatchObject({ positionSeconds: 7 });
    }),
);

for (const [lastWrite, why] of [
  [2, "the Place was saved on the device"],
  [3, "the next server write was recorded"],
  [4, "the server write was verified"],
] as const) {
  it.effect(`a Book's Place survives a kill just after ${why}`, () =>
    Effect.gen(function* () {
      const source = (yield* makePretendServer).booksAndShows();
      yield* signIn(source);
      const storage = yield* makePretendStorage;
      const killed = yield* Deferred.make<void>();
      let writes = 0;
      const before = yield* openToKill(
        {
          ...storage,
          write: (changes) =>
            Effect.suspend(() => {
              if (++writes < lastWrite) return storage.write(changes);
              if (writes > lastWrite) return Effect.never;
              return storage
                .write(changes)
                .pipe(
                  Effect.andThen(Deferred.succeed(killed, undefined)),
                  Effect.andThen(Effect.never),
                );
            }),
        },
        { progressSource: source },
      );
      yield* before.playBook("tides");
      yield* before.listen(5);
      yield* Deferred.await(killed);

      const sent = yield* Deferred.make<void>();
      const after = yield* openApp(storage, {
        progressSource: {
          readProgress: source.readProgress,
          saveProgress: (item, progress) =>
            source
              .saveProgress(item, progress)
              .pipe(Effect.andThen(Deferred.succeed(sent, undefined)), Effect.asVoid),
        },
      });
      if (lastWrite < 4) yield* Deferred.await(sent);
      else yield* after.settle;
      expect(yield* source.readProgress({ kind: "book", id: "tides" })).toMatchObject({
        positionSeconds: 5,
      });
      expect(after.state().player).toMatchObject({ status: "paused", positionSeconds: 5 });
      expect(yield* Deferred.isDone(sent)).toBe(lastWrite < 4);
    }),
  );
}

it.effect("the end and the menu finish a Book, and the menu can make it unfinished", () =>
  Effect.gen(function* () {
    const progressSource = (yield* makePretendServer).booksAndShows();
    yield* signIn(progressSource);
    const storage = yield* makePretendStorage;
    const short = book("short", { durationSeconds: 8, chapters: [] });
    const app = yield* openApp(storage, { progressSource, books: [short] });
    const read = progressSource.readProgress({ kind: "book", id: short.id });

    yield* app.playBook(short.id);
    yield* app.listen(8);
    expect(app.state().player.status).toBe("ended");
    expect(yield* read).toMatchObject({ finished: true });
    yield* app.playBook(short.id);
    expect(app.state().player).toMatchObject({ status: "playing", positionSeconds: 0 });
    yield* app.listen(2);
    yield* app.markFinished({ kind: "book", id: short.id }, true);
    yield* app.settle;
    expect(app.state().player.status).toBe("ended");
    expect(yield* read).toMatchObject({ finished: true });
    yield* app.markFinished({ kind: "book", id: short.id }, false);
    yield* app.settle;
    expect(yield* read).toMatchObject({ finished: false, positionSeconds: 0 });
    yield* app.playBook(short.id);
    expect(app.state().player).toMatchObject({ status: "playing", positionSeconds: 0 });
  }),
);

it.effect("a Book that Audiobookshelf finishes while paused can be replayed within a minute", () =>
  Effect.gen(function* () {
    const progressSource = (yield* makePretendServer).booksAndShows();
    yield* signIn(progressSource);
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage, { progressSource });
    yield* app.playBook("tides");
    yield* app.listen(7);
    yield* app.pause;
    yield* app.settle;
    yield* TestClock.adjust(1000);
    yield* progressSource.saveProgress(
      { kind: "book", id: "tides" },
      {
        positionSeconds: 3600,
        durationSeconds: 3600,
        finished: true,
        dismissed: false,
      },
    );
    yield* TestClock.adjust(15_000);
    expect(app.state().player.status).toBe("ended");
    yield* app.playBook("tides");
    expect(app.state().player).toMatchObject({ status: "playing", positionSeconds: 0 });
  }),
);

it.effect("Pause cancels a Book resume while it waits for Audiobookshelf", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    const answered = yield* Deferred.make<void>();
    const asked = yield* Deferred.make<void>();
    let slow = false;
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage, {
      progressSource: {
        saveProgress: source.saveProgress,
        readProgress: (item) =>
          Effect.suspend(() =>
            slow
              ? Deferred.succeed(asked, undefined).pipe(
                  Effect.andThen(Deferred.await(answered)),
                  Effect.andThen(source.readProgress(item)),
                )
              : source.readProgress(item),
          ),
      },
    });
    yield* app.playBook("tides");
    yield* app.listen(7);
    yield* app.pause;
    yield* TestClock.adjust(MINUTE + 1000);
    slow = true;
    const resuming = yield* Effect.forkScoped(app.play, { startImmediately: true });
    yield* Deferred.await(asked);
    yield* app.pause;
    yield* Deferred.succeed(answered, undefined);
    yield* Fiber.join(resuming);
    expect(app.state().player).toMatchObject({ status: "paused", positionSeconds: 7 });
  }),
);

it.effect("every Book keeps its own Place, also after the app was killed", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, listen, seek, pause, settle } = yield* openToKill(storage);
    yield* playBook("tides");
    yield* seek(600);
    yield* listen(20);
    yield* playBook("light");
    yield* listen(40);
    yield* pause;
    yield* settle;

    const again = yield* openApp(storage);
    yield* again.settle;
    expect(again.state()).toMatchObject({
      book: { id: "light" },
      player: { status: "paused", positionSeconds: 40, item: { id: "light" } },
    });
    yield* again.playBook("tides");
    expect(yield* again.player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "tides", medium: "audiobook" },
      positionSeconds: 620,
    });
  }),
);

/** Where the listener is after each save of the scenario below, and how fast it plays. */
const saves = [
  { why: "starting a Book", id: "tides", positionSeconds: 0, speed: 1 },
  { why: "five seconds of it", id: "tides", positionSeconds: 5, speed: 1 },
  { why: "a jump to a Chapter", id: "tides", positionSeconds: 1200, speed: 1 },
  { why: "another speed", id: "tides", positionSeconds: 1200, speed: 1.5 },
  { why: "a pause", id: "tides", positionSeconds: 1203, speed: 1.5 },
  { why: "a seek while paused", id: "tides", positionSeconds: 90, speed: 1.5 },
  { why: "another Book", id: "light", positionSeconds: 0, speed: 1 },
  { why: "five seconds of that one", id: "light", positionSeconds: 5, speed: 1 },
  { why: "an Episode", id: "pilot", positionSeconds: 0, speed: 1 },
  { why: "five seconds of the Episode", id: "pilot", positionSeconds: 5, speed: 1 },
  { why: "another speed for its Show", id: "pilot", positionSeconds: 5, speed: 1.2 },
];

/** Storage of an app that is killed after so many saves. Whatever it does then never happens. */
function killedAfter(count: number, storage: StorageService): StorageService {
  let done = 0;
  return {
    read: storage.read,
    keys: storage.keys,
    write: (changes) =>
      Effect.suspend(() => (++done > count ? Effect.never : storage.write(changes))),
  };
}

for (const [at, { why, id, ...place }] of saves.entries()) {
  it.effect(`what is played, its Place and its speed survive being killed after ${why}`, () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const before = yield* openToKill(killedAfter(at + 1, storage));
      for (const step of [
        before.playBook("tides"),
        before.listen(5),
        before.goToChapter(1),
        before.setSpeed(1.5),
        before.listen(2),
        before.pause,
        before.seek(90),
        before.playBook("light"),
        before.listen(5),
        before.playEpisode("pilot"),
        before.listen(5),
        before.setSpeed(1.2),
      ])
        yield* Effect.andThen(step, before.settle);

      const { state, player, settle } = yield* openApp(storage);
      yield* settle;
      expect(state().player).toMatchObject({ status: "paused", item: { id }, ...place });
      expect((yield* player.snapshot).status).toBe("idle");
    }),
  );
}

for (const { away, back } of [
  { away: 0.9 * MINUTE, back: 0 },
  { away: MINUTE, back: 10 },
  { away: 59 * MINUTE, back: 10 },
  { away: 60 * MINUTE, back: 30 },
]) {
  it.effect(`resuming after ${away / MINUTE} minutes goes back ${back} seconds`, () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const { playBook, seek, pause, play, player, settings, settle } = yield* openToKill(storage);
      yield* playBook("tides");
      yield* seek(600);
      yield* pause;
      yield* settle;
      yield* TestClock.adjust(away);
      yield* play;
      expect(yield* player.snapshot).toMatchObject({
        status: "playing",
        positionSeconds: 600 - back,
      });

      // The same from the page of a Book after a restart.
      yield* pause;
      yield* seek(500);
      yield* settle;
      yield* TestClock.adjust(away);
      const again = yield* openApp(storage);
      yield* again.playBook("tides");
      expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 500 - back });

      settings.setState({ goBackOnResume: false });
      yield* pause;
      yield* seek(600);
      yield* settle;
      yield* TestClock.adjust(away);
      yield* play;
      expect(yield* player.snapshot).toMatchObject({ positionSeconds: 600 });
    }),
  );
}

it.effect("resuming never goes back past the beginning", () =>
  Effect.gen(function* () {
    const { playBook, listen, pause, play, player } = yield* openApp(yield* makePretendStorage);
    yield* playBook("tides");
    yield* listen(4);
    yield* pause;
    yield* TestClock.adjust(60 * MINUTE);
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ status: "playing", positionSeconds: 0 });
  }),
);

const heardElsewhere = (positionSeconds: number, updatedAt: number, finished = false) =>
  new Map([
    ["tides", { id: "book/tides", positionSeconds, updatedAt, finished, dismissed: false }],
  ]);

it.effect("a Book that was heard on another device goes on from there", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    // The server's clock is an hour ahead, which mustn't take away what is heard here afterwards.
    const progress = heardElsewhere(1000, 60 * MINUTE);
    const first = yield* openToKill(storage, { progress });
    yield* first.playBook("tides");
    expect(yield* first.player.snapshot).toMatchObject({ positionSeconds: 970 });
    yield* first.listen(20);
    yield* first.pause;
    yield* first.settle;

    const second = yield* openToKill(storage, { progress });
    yield* second.playBook("tides");
    expect(yield* second.player.snapshot).toMatchObject({ positionSeconds: 990 });
    yield* second.pause;
    yield* second.settle;

    const third = yield* openApp(storage, { progress: heardElsewhere(2000, 90 * MINUTE) });
    yield* third.playBook("tides");
    expect(yield* third.player.snapshot).toMatchObject({ positionSeconds: 1970 });
  }),
);

it.effect("a Book that has ended, here or elsewhere, starts over", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, seek, listen, play, player, state, settle } = yield* openToKill(storage);
    yield* playBook("tides");
    yield* seek(3598);
    yield* listen(3);
    expect(state().player.status).toBe("ended");
    yield* settle;

    const again = yield* openApp(storage);
    yield* again.playBook("tides");
    expect(yield* again.player.snapshot).toMatchObject({ status: "playing", positionSeconds: 0 });

    yield* play;
    expect(yield* player.snapshot).toMatchObject({ status: "playing", positionSeconds: 0 });

    const elsewhere = yield* openApp(yield* makePretendStorage, {
      progress: heardElsewhere(1000, 1, true),
    });
    yield* elsewhere.playBook("tides");
    expect(yield* elsewhere.player.snapshot).toMatchObject({ positionSeconds: 0 });
  }),
);

it.effect("another Chapter offers the way back until a minute was listened to", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { playBook, listen, goToChapter, setSpeed, notices, notice, state, settle } = app;
    yield* playBook("tides");
    yield* listen(100);
    yield* goToChapter(2);
    yield* goToChapter(1);
    yield* settle;
    expect(state().player).toMatchObject({ status: "playing", positionSeconds: 1200 });
    // Twice as fast, a minute of listening is two of the Book.
    yield* setSpeed(2);
    yield* listen(59);
    const offer = notice();
    expect(offer?.type).toBe("jumped");
    // To where the listener was, and not to the first Chapter that was tried.
    yield* notices.act(offer?.id ?? -1);
    yield* settle;
    expect(state().player).toMatchObject({ status: "playing", positionSeconds: 100 });
    expect(notice()).toBeUndefined();

    yield* goToChapter(2);
    yield* listen(60);
    expect(notice()).toBeUndefined();
    yield* goToChapter(0);
    yield* playBook("light");
    expect(notice()).toBeUndefined();
  }),
);

it.effect.each(["Chapter", "bookmark"] as const)(
  "the way back after opening a %s waits while its notice is in use",
  (destination) =>
    Effect.gen(function* () {
      const app = yield* openApp(yield* makePretendStorage);
      yield* app.playBook("tides");
      if (destination === "Chapter") yield* app.goToChapter(1);
      else yield* app.goToBookmark("tides", 120);
      for (const hold of ["focus", "pointer", "screen-reader"] as const) {
        yield* app.notices.hold(hold, true);
        yield* app.listen(60);
        expect(app.notice()?.type).toBe("jumped");
        yield* app.notices.hold(hold, false);
      }
      yield* app.listen(59);
      expect(app.notice()?.type).toBe("jumped");
      yield* app.listen(1);
      expect(app.notice()).toBeUndefined();
    }),
);

it.effect("rechecks a queued bookmark deletion after an earlier edit reaches the server", () =>
  Effect.gen(function* () {
    const removed = { bookId: "tides", positionSeconds: 20, title: "Delete this" };
    const saved = { bookId: "tides", positionSeconds: 120, title: "Keep this" };
    const offline = Effect.fail(new SourceFailure({ reason: "offline" }));
    const remote = new Map<number, BookBookmark>([[20, removed]]);
    let online = true;
    const bookmarkSource = {
      readAllBookmarks: Effect.suspend(() =>
        online ? Effect.succeed({ items: [...remote.values()], unreadable: [] }) : offline,
      ),
      saveBookmark: (bookId, bookmark) =>
        Effect.sync(() => {
          remote.set(bookmark.positionSeconds, { bookId, ...bookmark });
          // Audiobookshelf's own app recreates the bookmark after Soundfold read the list.
          remote.set(20, removed);
        }),
      removeBookmark: (_bookId, seconds) => Effect.sync(() => void remote.delete(seconds)),
    } satisfies NonNullable<NonNullable<Parameters<typeof openApp>[1]>["bookmarkSource"]>;
    const app = yield* openApp(yield* makePretendStorage, { bookmarkSource });
    yield* app.playBook("tides");
    while (!app.bookmarks?.state.getState()?.get("tides")) yield* TestClock.adjust("1 second");
    expect(app.bookmarks?.state.getState()?.get("tides")).toEqual([removed]);

    online = false;
    expect(yield* app.saveBookmark(saved)).toBe(true);
    expect(yield* app.removeBookmark("tides", 20)).toBe(true);
    expect(app.bookmarks?.state.getState()?.get("tides")).toEqual([saved]);
    remote.delete(20);
    online = true;
    yield* app.bookmarks?.refresh ?? Effect.void;
    yield* TestClock.adjust("1 second");
    expect([...remote.values()]).toEqual([saved]);
  }),
);

it.effect(
  "replays unsent Up Next edits after reopening and leaves Up Next alone while playing",
  () =>
    Effect.gen(function* () {
      const server = yield* makePretendServer;
      const source = server.booksAndShows();
      yield* signIn(source);
      const pilot = { id: "pilot", showId: "signal", libraryId: "shows" };
      const tenth = { id: "tenth", showId: "signal", libraryId: "shows" };
      const slack = { id: "slack", showId: "tide", libraryId: "shows" };
      yield* source.changeUpNext({ kind: "add", episode: pilot, at: "last" });
      yield* source.changeUpNext({ kind: "add", episode: tenth, at: "last" });

      const storage = yield* makePretendStorage;
      const first = yield* Scope.make();
      const app = yield* openApp(storage, { upNextSource: source }).pipe(Scope.provide(first));
      if (!app.upNext) return yield* Effect.die("Up Next did not start");
      const changes = yield* Queue.unbounded<void>();
      app.upNext.state.subscribe(() => Queue.offerUnsafe(changes, undefined));
      while (!app.upNext.state.getState()?.length) yield* Queue.take(changes);
      expect(app.upNext.state.getState()).toEqual([pilot, tenth]);

      yield* server.setOnline(false);
      yield* app.editUpNext({
        kind: "move",
        episodeId: tenth.id,
        nearId: pilot.id,
        side: "before",
      });
      yield* app.editUpNext({ kind: "add", episode: slack, at: "last" });
      expect(app.upNext?.state.getState()).toEqual([tenth, pilot, slack]);
      yield* Scope.close(first, Exit.void);

      const reopened = yield* openApp(storage, { upNextSource: source });
      if (!reopened.upNext) return yield* Effect.die("Up Next did not reopen");
      reopened.upNext.state.subscribe(() => Queue.offerUnsafe(changes, undefined));
      while (!reopened.upNext.state.getState()?.length) yield* Queue.take(changes);
      expect(reopened.upNext.state.getState()).toEqual([tenth, pilot, slack]);
      yield* server.setOnline(true);
      yield* source.changeUpNext({ kind: "remove", episodeId: tenth.id });
      const other = { id: "from-another-device", showId: "tide", libraryId: "shows" };
      yield* source.changeUpNext({ kind: "add", episode: other, at: "first" });
      yield* reopened.upNext.setForeground(true);
      while (
        reopened.upNext.state.getState()?.[0]?.id !== other.id ||
        !reopened.upNext.state.getState()?.some(({ id }) => id === slack.id)
      )
        yield* Queue.take(changes);
      expect(reopened.upNext.state.getState()).toEqual([other, pilot, slack]);
      expect(yield* source.readUpNext).toEqual([other, pilot, slack]);

      yield* reopened.playEpisode(tenth.id);
      expect(reopened.state().episode?.id).toBe(tenth.id);
      expect(reopened.upNext?.state.getState()).toEqual([other, pilot, slack]);
    }),
);

it.effect(
  "keeps an offline bookmark from the notification and can go there and back after reopening",
  () =>
    Effect.gen(function* () {
      const server = yield* makePretendServer;
      const source = server.booksAndShows();
      yield* source.signIn(
        account.address,
        { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
        () => Effect.void,
      );
      const storage = yield* makePretendStorage;
      const first = yield* Scope.make();
      const app = yield* openApp(storage, { bookmarkSource: source }).pipe(Scope.provide(first));
      while (!app.bookmarks?.state.getState()) yield* TestClock.adjust("1 second");
      yield* app.playBook("tides");
      yield* app.seek(120.5);
      yield* server.setOnline(false);
      yield* app.press({ type: "bookmark" });
      yield* TestClock.adjust("1 second");
      const bookmark = { bookId: "tides", positionSeconds: 120.5, title: "From the notification" };
      expect(app.bookmarks?.state.getState()?.get("tides")).toEqual([bookmark]);
      yield* Scope.close(first, Exit.void);

      const reopened = yield* openApp(storage, { bookmarkSource: source });
      while (!reopened.bookmarks?.state.getState()) yield* TestClock.adjust("1 second");
      expect(reopened.bookmarks?.state.getState()?.get("tides")).toEqual([bookmark]);
      yield* server.setOnline(true);
      yield* source.saveBookmark("tides", { title: "From Audiobookshelf", positionSeconds: 85 });
      yield* reopened.bookmarks?.setForeground(true) ?? Effect.void;
      yield* TestClock.adjust("1 second");
      expect(yield* source.readBookmarks("tides")).toContainEqual({
        positionSeconds: 120.5,
        title: "From the notification",
      });
      expect(reopened.bookmarks?.state.getState()?.get("tides")).toContainEqual({
        bookId: "tides",
        title: "From Audiobookshelf",
        positionSeconds: 85,
      });

      yield* reopened.playBook("tides");
      yield* reopened.seek(70);
      yield* reopened.goToBookmark("tides", 120.5);
      expect(reopened.state().player.positionSeconds).toBe(120.5);
      const notice = reopened.notice();
      expect(notice).toMatchObject({ type: "jumped", to: "bookmark" });
      yield* reopened.notices.act(notice?.id ?? -1);
      expect(reopened.state().player.positionSeconds).toBe(70);

      // The server can know about a rename that hasn't reached the notification's device yet.
      yield* source.saveBookmark("tides", { positionSeconds: 120.5, title: "Renamed elsewhere" });
      yield* reopened.seek(120.5);
      yield* reopened.press({ type: "bookmark" });
      yield* TestClock.adjust("1 second");
      expect(yield* source.readBookmarks("tides")).toContainEqual({
        positionSeconds: 120.5,
        title: "Renamed elsewhere",
      });
    }),
);

it.effect("each Book keeps its own speed, and the others follow the one in Settings", () =>
  Effect.gen(function* () {
    const { playBook, setSpeed, press, settings, state, settle } = yield* openApp(
      yield* makePretendStorage,
    );
    settings.setState({ bookSpeed: 1.3 });
    yield* playBook("tides");
    yield* settle;
    expect(state().player.speed).toBe(1.3);
    yield* setSpeed(2.04);
    yield* playBook("light");
    yield* settle;
    expect(state().player.speed).toBe(1.3);
    settings.setState({ bookSpeed: 1 });
    yield* settle;
    expect(state().player).toMatchObject({ status: "playing", speed: 1 });
    yield* playBook("tides");
    yield* settle;
    expect(state().player.speed).toBe(2);
    // The button on the notification.
    yield* press({ type: "change-speed" });
    yield* settle;
    expect(state().player.speed).toBe(1);
    yield* press({ type: "change-speed" });
    yield* settle;
    expect(state().player.speed).toBe(1.2);
    yield* setSpeed(9);
    expect(state().player.speed).toBe(3);
  }),
);

it.effect("buttons skip by the lengths in Settings, and by Chapter", () =>
  Effect.gen(function* () {
    const { playBook, press, settings, state, settle, seek } = yield* openApp(
      yield* makePretendStorage,
    );
    yield* playBook("tides");
    yield* seek(100);
    yield* press({ type: "next" });
    yield* settle;
    expect(state().player.positionSeconds).toBe(130);
    settings.setState({ bookBackSeconds: 45, bookForwardSeconds: 60 });
    yield* settle;
    expect(state().player.item?.skips).toEqual({ backSeconds: 45, forwardSeconds: 60 });
    yield* press({ type: "skip-back" });
    yield* settle;
    expect(state().player.positionSeconds).toBe(85);
    for (const positionSeconds of [1200, 2400, 2400]) {
      yield* press({ type: "next-chapter" });
      yield* settle;
      expect(state().player.positionSeconds).toBe(positionSeconds);
    }
    for (const positionSeconds of [1200, 0, 0]) {
      yield* press({ type: "previous-chapter" });
      yield* settle;
      expect(state().player.positionSeconds).toBe(positionSeconds);
    }
  }),
);

it.effect("a Book leaves the Queue as it is, and music brings it back or keeps it", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.playBook("tides");
    yield* app.listen(7);
    // While the Book plays on.
    expect(yield* app.add([track("4")], "last")).toBe(1);
    yield* app.settle;
    expect(app.state()).toMatchObject({
      queue: undefined,
      book: { id: "tides" },
      player: { status: "playing", item: { id: "tides" }, positionSeconds: 7 },
    });

    const again = yield* openApp(storage);
    yield* again.settle;
    yield* again.playAlbum([track("9")]);
    yield* again.settle;
    expect(again.state()).toMatchObject({ book: undefined, player: { item: { id: "9" } } });
    yield* again.notices.act(again.notice()?.id ?? -1);
    yield* again.settle;
    expect(again.state()).toMatchObject({
      queue: [...album, track("4")],
      player: { status: "paused", index: 1, positionSeconds: 3 },
    });
    yield* again.playBook("tides");
    expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 5 });
  }),
);

/** What is Parked, the latest first, and where each was left. */
const parkedIn = ({ state }: Pick<Effect.Success<ReturnType<typeof openApp>>, "state">) =>
  state().parked.map((parked) => {
    const at = parked.positionSeconds;
    switch (parked.medium) {
      case "music":
        return `${parked.track.id}@${at}`;
      case "audiobook":
        return `${parked.book.id}@${at}`;
      case "podcast":
        return `${parked.episode.id}@${at}`;
    }
  });

it.effect("another Medium Parks the current one, and each resumes at its Place and speed", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    expect(app.state().parked).toEqual([]);
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.playBook("tides");
    yield* app.setSpeed(1.5);
    yield* app.listen(4);
    expect(parkedIn(app)).toEqual(["2@3"]);
    yield* app.playEpisode("pilot");
    yield* app.setSpeed(1.2);
    yield* app.listen(5);
    expect(parkedIn(app)).toEqual(["tides@6", "2@3"]);

    yield* app.resume("music");
    expect(yield* app.player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "2" },
      positionSeconds: 3,
      speed: 1,
    });
    expect(app.state()).toMatchObject({ queue: album, book: undefined, episode: undefined });
    expect(parkedIn(app)).toEqual(["pilot@6", "tides@6"]);

    // Any sooner, it would be a double tap.
    yield* TestClock.adjust(1000);
    yield* app.resume("audiobook");
    expect(yield* app.player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "tides" },
      positionSeconds: 6,
      speed: 1.5,
    });
    expect(parkedIn(app)).toEqual(["2@3", "pilot@6"]);

    yield* TestClock.adjust(1000);
    yield* app.resume("podcast");
    expect(yield* app.player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "pilot" },
      positionSeconds: 6,
      speed: 1.2,
    });
    expect(parkedIn(app)).toEqual(["tides@6", "2@3"]);
  }),
);

/** What is current and what is Parked after each save of the scenario below. */
const parkedSaves = [
  { why: "music started", places: ["2@0"] },
  { why: "five seconds of it", places: ["2@5"] },
  { why: "the Queue was left", places: ["2@7"] },
  { why: "a Book started", places: ["tides@0", "2@7"] },
  { why: "five seconds of the Book", places: ["tides@5", "2@7"] },
  { why: "another speed", places: ["tides@5", "2@7"], bookSpeed: 1.5 },
  { why: "the Book was left", places: ["tides@8", "2@7"], bookSpeed: 1.5 },
  { why: "an Episode started", places: ["pilot@0", "tides@8", "2@7"], bookSpeed: 1.5 },
  { why: "adding to the Parked Queue", places: ["pilot@0", "tides@8", "2@7"], added: true },
  { why: "five seconds of the Episode", places: ["pilot@5", "tides@8", "2@7"], added: true },
  { why: "the Episode was left", places: ["pilot@6", "tides@8", "2@7"], added: true },
  { why: "music went on", places: ["2@7", "pilot@6", "tides@8"], added: true },
  {
    why: "the changed Queue was the other devices' too",
    places: ["2@7", "pilot@6", "tides@8"],
    added: true,
  },
  { why: "five more seconds of it", places: ["2@12", "pilot@6", "tides@8"], added: true },
];

for (const [at, { why, places, bookSpeed, added }] of parkedSaves.entries()) {
  it.effect(`every Medium keeps its Place when the app is killed after ${why}`, () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const before = yield* openToKill(killedAfter(at + 1, storage));
      for (const step of [
        before.playAlbum(album, 1),
        before.listen(7),
        before.playBook("tides"),
        before.listen(5),
        before.setSpeed(1.5),
        before.listen(2),
        before.playEpisode("pilot"),
        before.add([track("4")], "next"),
        before.listen(6),
        before.resume("music"),
        before.listen(5),
      ])
        yield* Effect.andThen(step, before.settle);

      const after = yield* openApp(storage);
      yield* after.settle;
      const { item, positionSeconds, status } = after.state().player;
      expect(status).toBe("paused");
      expect([`${item?.id}@${positionSeconds}`, ...parkedIn(after)]).toEqual(places);
      if (places.length > 1 && !places[0]?.startsWith("2@")) {
        yield* after.resume("music");
        expect(yield* after.player.snapshot).toMatchObject({ item: { id: "2" } });
      }
      expect(ids(after.state().queue ?? [])).toEqual(
        added ? ["1", "2", "4", "3"] : ["1", "2", "3"],
      );
      if (bookSpeed === undefined) return;
      yield* TestClock.adjust(1000);
      yield* after.resume("audiobook");
      expect((yield* after.player.snapshot).speed).toBe(bookSpeed);
    }),
  );
}

it.effect("Play next and Add to Queue go to the Parked Queue without starting it", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.playEpisode("pilot");
    yield* app.listen(2);
    expect(yield* app.add([track("4")], "next")).toBe(1);
    expect(yield* app.add([track("5")], "last")).toBe(1);
    expect(yield* app.player.snapshot).toMatchObject({ status: "playing", item: { id: "pilot" } });
    expect(app.state()).toMatchObject({ queue: undefined, episode: { id: "pilot" } });
    expect(parkedIn(app)).toEqual(["2@3"]);
    yield* app.resume("music");
    expect(ids(app.state().queue ?? [])).toEqual(["1", "2", "4", "3", "5"]);
    expect(yield* app.player.snapshot).toMatchObject({ index: 1, positionSeconds: 3 });
  }),
);

it.effect.each(["next", "last"] as const)(
  "a Queue that ended is Parked at its start, and goes on with what is added %s",
  (where) =>
    Effect.gen(function* () {
      const app = yield* openApp(yield* makePretendStorage);
      yield* app.playAlbum(album, 2);
      yield* app.listen(60);
      expect(app.state().player.status).toBe("ended");
      yield* app.playBook("tides");
      expect(parkedIn(app)).toEqual(["1@0"]);
      yield* app.add([track("4"), track("5")], where);
      expect(parkedIn(app)).toEqual(["4@0"]);
      yield* app.add([track("6")], where);
      yield* app.resume("music");
      expect(ids(app.state().queue ?? [])).toEqual(
        where === "next" ? ["1", "2", "3", "4", "6", "5"] : ["1", "2", "3", "4", "5", "6"],
      );
      expect(yield* app.player.snapshot).toMatchObject({ status: "playing", item: { id: "4" } });
    }),
);

it.effect.each(["goes on", "closes"] as const)(
  "a Parked Queue that couldn't be saved is saved when the app %s",
  (then) =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      let isFull = false;
      const running = Scope.makeUnsafe();
      const app = yield* openApp({
        ...storage,
        write: (changes) =>
          Effect.suspend(() =>
            isFull ? Effect.fail(new StorageFailure({ reason: "full" })) : storage.write(changes),
          ),
      }).pipe(Scope.provide(running));
      yield* app.playAlbum(album, 1);
      yield* app.playBook("tides");
      yield* app.settle;
      isFull = true;
      yield* app.add([track("4")], "last");
      yield* app.settle;
      isFull = false;
      if (then === "closes") yield* Scope.close(running, Exit.void);
      else yield* app.listen(1);

      const again = yield* openApp(storage);
      yield* again.settle;
      yield* again.resume("music");
      expect(ids(again.state().queue ?? [])).toEqual(["1", "2", "3", "4"]);
    }),
);

it.effect("what plays on while Audiobookshelf is asked is Parked where it got to", () =>
  Effect.gen(function* () {
    const server = (yield* makePretendServer).booksAndShows();
    yield* signIn(server);
    let answer = yield* Deferred.make<void>();
    const app = yield* openApp(yield* makePretendStorage, {
      progressSource: {
        saveProgress: server.saveProgress,
        readProgress: (item) =>
          Effect.andThen(
            Effect.suspend(() => Deferred.await(answer)),
            server.readProgress(item),
          ),
      },
    });
    yield* app.playAlbum(album);
    yield* app.listen(3);
    const playing = yield* Effect.forkScoped(app.playBook("tides"), { startImmediately: true });
    yield* app.next;
    yield* app.advance(2);
    yield* app.settle;
    yield* Deferred.succeed(answer, undefined);
    yield* Fiber.join(playing);
    expect(app.state().book?.id).toBe("tides");
    expect(parkedIn(app)).toEqual(["2@2"]);

    yield* app.advance(4);
    answer = yield* Deferred.make<void>();
    const resuming = yield* Effect.forkScoped(app.playEpisode("pilot"), { startImmediately: true });
    yield* app.advance(3);
    yield* app.settle;
    yield* Deferred.succeed(answer, undefined);
    yield* Fiber.join(resuming);
    expect(parkedIn(app)).toEqual(["tides@7", "2@2"]);
    yield* app.resume("music");
    expect(yield* app.player.snapshot).toMatchObject({ item: { id: "2" }, positionSeconds: 2 });
  }),
);

it.effect("a Medium stays Parked until it is finished or another item replaces it", () =>
  Effect.gen(function* () {
    const progress = new Map<string, KeptProgress>();
    const app = yield* openApp(yield* makePretendStorage, { progress });
    yield* app.playBook("tides");
    yield* app.listen(6);
    yield* app.playEpisode("pilot");
    yield* app.listen(7);
    yield* app.playBook("light");
    yield* app.listen(8);
    yield* app.playEpisode("slack");
    yield* app.listen(9);
    expect(parkedIn(app)).toEqual(["light@8"]);
    yield* app.playAlbum(album);
    expect(parkedIn(app)).toEqual(["slack@9", "light@8"]);

    yield* app.markFinished({ kind: "book", id: "light" }, true);
    expect(parkedIn(app)).toEqual(["slack@9"]);

    // Another device goes on with the Episode, and finishes it.
    const elsewhere = { id: "episode/slack", positionSeconds: 900, dismissed: false };
    progress.set("slack", { ...elsewhere, updatedAt: 60_000, finished: false });
    app.library.setState({ version: 1 });
    yield* app.settle;
    expect(parkedIn(app)).toEqual(["slack@900"]);
    progress.set("slack", { ...elsewhere, updatedAt: 70_000, finished: true });
    app.library.setState({ version: 2 });
    yield* app.settle;
    expect(parkedIn(app)).toEqual([]);

    // Those that were replaced kept their Places.
    yield* app.playBook("tides");
    expect(yield* app.player.snapshot).toMatchObject({ positionSeconds: 6 });
  }),
);

it.effect(
  "a double tap resumes or Dismisses one Parked Medium, not also what takes its place",
  () =>
    Effect.gen(function* () {
      const app = yield* openApp(yield* makePretendStorage);
      yield* app.playBook("tides");
      yield* app.listen(6);
      yield* app.playEpisode("pilot");
      yield* app.listen(7);
      yield* app.playAlbum(album);
      yield* app.listen(3);
      yield* app.resume("podcast");
      yield* TestClock.adjust(200);
      yield* app.resume("music");
      expect(app.state().episode?.id).toBe("pilot");
      expect(parkedIn(app)).toEqual(["1@3", "tides@6"]);
      yield* TestClock.adjust(1000);
      expect(yield* app.dismiss("music")).toBe(true);
      yield* TestClock.adjust(200);
      expect(yield* app.dismiss("audiobook")).toBe(false);
      expect(parkedIn(app)).toEqual(["tides@6"]);
      yield* TestClock.adjust(1000);
      yield* app.dismiss("audiobook");
      expect(parkedIn(app)).toEqual([]);
    }),
);

/** One of several devices that share a server. Each has its own storage and its own copy of the progress. */
const openDevice = Effect.fnUntraced(function* (
  server: Effect.Success<typeof makePretendServer>,
  storage: StorageService,
) {
  const source = server.booksAndShows();
  yield* signIn(source);
  const progress = new Map<string, KeptProgress>();
  const written = yield* Queue.unbounded<void>();
  const told = Queue.offer(written, undefined);
  const app = yield* openToKill(storage, {
    progress,
    progressSource: {
      readProgress: source.readProgress,
      saveProgress: (...save) => Effect.tap(source.saveProgress(...save), told),
      dismiss: (item) => Effect.tap(source.dismiss(item), told),
    },
  });
  yield* app.settle;
  return {
    ...app,
    source,
    /** Waits until this device has written something to the server. */
    written: Queue.take(written),
    /** Reads what the server knows, as when the app comes back. */
    refresh: Effect.gen(function* () {
      for (const { kind, id, ...one } of (yield* source.readAllProgress).items)
        progress.set(id, { id: `${kind}/${id}`, ...one });
      app.library.setState(({ version }) => ({ version: version + 1 }));
      yield* app.settle;
    }),
  };
});
const tides = { kind: "book", id: "tides" } as const;

it.effect("Dismissing a Book or an Episode applies on every device and keeps its Place", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const [storage, other] = [yield* makePretendStorage, yield* makePretendStorage];
    const phone = yield* openDevice(server, storage);
    const browser = yield* openDevice(server, other);
    for (const app of [browser, phone]) {
      yield* app.playBook("tides");
      yield* app.listen(app === phone ? 90 : 1);
      yield* app.playEpisode("pilot");
      yield* app.listen(7);
      yield* app.playAlbum(album);
      yield* app.settle;
      yield* TestClock.adjust(MINUTE);
    }
    yield* browser.refresh;
    expect(parkedIn(browser)).toEqual(["pilot@7", "tides@90"]);

    yield* phone.dismiss("audiobook");
    expect(parkedIn(phone)).toEqual(["pilot@7"]);
    yield* TestClock.adjust(1000);
    yield* phone.dismiss("podcast");
    expect(parkedIn(phone)).toEqual([]);
    expect(phone.state().player).toMatchObject({ status: "playing", item: { id: "1" } });
    yield* phone.settle;
    // Before and after the device knows what the server made of it.
    expect(parkedIn(phone)).toEqual([]);
    yield* phone.refresh;
    expect(parkedIn(phone)).toEqual([]);
    yield* browser.refresh;
    expect(parkedIn(browser)).toEqual([]);
    const again = yield* openDevice(server, storage);
    expect(parkedIn(again)).toEqual([]);

    // Playing it anywhere brings it back. It was left on another device, so it goes back 30 seconds.
    yield* browser.playBook("tides");
    expect(yield* browser.player.snapshot).toMatchObject({ positionSeconds: 60 });
    yield* browser.listen(5);
    yield* browser.resume("music");
    yield* browser.settle;
    expect(parkedIn(browser)).toEqual(["tides@65"]);
    yield* again.refresh;
    expect(parkedIn(again)).toEqual(["tides@65"]);
  }),
);

it.effect("Dismissing music sets its Queue aside on this device, with its Place", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playAlbum(album, 1);
    yield* app.listen(7);
    // What is current can't be Dismissed.
    yield* app.dismiss("music");
    expect(app.state().player).toMatchObject({ status: "playing", item: { id: "2" } });
    yield* app.playBook("tides");
    yield* app.dismiss("music");
    expect(parkedIn(app)).toEqual([]);
    expect(app.state().player).toMatchObject({ status: "playing", item: { id: "tides" } });
    yield* app.settle;

    const again = yield* openApp(storage);
    yield* again.settle;
    expect(parkedIn(again)).toEqual([]);
    const [recent] = again.state().recentQueues;
    yield* again.add([track("4")], "last");
    expect(parkedIn(again)).toEqual(["4@0"]);
    yield* again.resumeQueue(recent?.id ?? "");
    expect(ids(again.state().queue ?? [])).toEqual(["1", "2", "3"]);
    expect(yield* again.player.snapshot).toMatchObject({ item: { id: "2" }, positionSeconds: 7 });
  }),
);

/** A Book Parked on one device, whose Place the server has too. */
const parkTides = Effect.fnUntraced(function* (
  device: Effect.Success<ReturnType<typeof openDevice>>,
) {
  yield* device.playBook("tides");
  yield* device.listen(90);
  yield* device.playAlbum(album);
  yield* device.settle;
  yield* TestClock.adjust(MINUTE);
});

it.effect("a Book Dismissed while offline is Dismissed on the server later", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const storage = yield* makePretendStorage;
    const phone = yield* openDevice(server, storage);
    yield* parkTides(phone);
    yield* server.setOnline(false);
    yield* phone.dismiss("audiobook");
    yield* phone.settle;
    yield* server.setOnline(true);
    expect(yield* phone.source.readProgress(tides)).toMatchObject({ dismissed: false });

    const again = yield* openDevice(server, storage);
    expect(parkedIn(again)).toEqual([]);
    yield* again.written;
    expect(yield* phone.source.readProgress(tides)).toMatchObject({
      dismissed: true,
      positionSeconds: 90,
      finished: false,
    });
  }),
);

it.effect("a Book Dismissed while offline comes back if it was played elsewhere since", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const storage = yield* makePretendStorage;
    const phone = yield* openDevice(server, storage);
    yield* parkTides(phone);
    yield* server.setOnline(false);
    yield* phone.dismiss("audiobook");
    yield* phone.settle;
    yield* server.setOnline(true);
    const browser = yield* openDevice(server, yield* makePretendStorage);
    yield* TestClock.adjust(100);
    yield* browser.playBook("tides");
    yield* browser.listen(5);
    yield* browser.pause;
    yield* browser.settle;

    const again = yield* openDevice(server, storage);
    yield* again.refresh;
    expect(parkedIn(again)).toEqual(["tides@65"]);
    yield* browser.refresh;
    expect(yield* browser.source.readProgress(tides)).toMatchObject({ dismissed: false });
  }),
);

it.effect("a Dismissal elsewhere takes nothing from what this device plays", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const storage = yield* makePretendStorage;
    const phone = yield* openDevice(server, storage);
    yield* phone.playBook("tides");
    yield* phone.listen(90);
    yield* phone.settle;
    const { source } = yield* openDevice(server, yield* makePretendStorage);
    yield* source.dismiss(tides);
    yield* phone.refresh;
    yield* phone.listen(10);
    yield* phone.pause;
    yield* phone.settle;
    const read = source.readProgress(tides);
    expect(yield* read).toMatchObject({ positionSeconds: 100, dismissed: false });

    // Dismissed there after more was heard here, which the server doesn't have yet.
    yield* server.setOnline(false);
    yield* phone.play;
    yield* phone.listen(20);
    yield* phone.playAlbum(album);
    yield* phone.settle;
    yield* TestClock.adjust(MINUTE);
    yield* server.setOnline(true);
    yield* source.dismiss(tides);
    const again = yield* openDevice(server, storage);
    yield* again.written;
    yield* again.refresh;
    expect(yield* read).toMatchObject({ positionSeconds: 120, dismissed: true });
    expect(parkedIn(again)).toEqual([]);
    yield* again.playBook("tides");
    expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 110 });
  }),
);

it.effect("a Dismissal keeps the Place here that couldn't be put in order", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const storage = yield* makePretendStorage;
    const phone = yield* openDevice(server, storage);
    yield* parkTides(phone);
    // Heard elsewhere first, and then for longer on the phone, which doesn't know. Only the clocks would.
    const { source } = yield* openDevice(server, yield* makePretendStorage);
    yield* source.saveProgress(tides, {
      positionSeconds: 300,
      durationSeconds: 1800,
      finished: false,
      dismissed: false,
    });
    yield* server.setOnline(false);
    yield* TestClock.adjust(MINUTE);
    yield* phone.playBook("tides");
    yield* phone.seek(500);
    yield* phone.listen(10);
    yield* phone.playAlbum(album);
    yield* phone.settle;
    yield* TestClock.adjust(1000);
    yield* phone.dismiss("audiobook");
    yield* phone.settle;
    yield* TestClock.adjust(MINUTE);
    yield* server.setOnline(true);

    const again = yield* openDevice(server, storage);
    yield* again.written;
    yield* again.refresh;
    expect(yield* source.readProgress(tides)).toMatchObject({ dismissed: true });
    expect(parkedIn(again)).toEqual([]);
    expect(placeToRecover(again.state(), tides)?.device.positionSeconds).toBeGreaterThan(450);
    yield* again.playBook("tides");
    expect((yield* again.player.snapshot).positionSeconds).toBe(270);
  }),
);

it.effect("a Book that was finished again on another device stays finished", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const storage = yield* makePretendStorage;
    const phone = yield* openDevice(server, storage);
    yield* parkTides(phone);
    const { source } = yield* openDevice(server, yield* makePretendStorage);
    const finish = source.saveProgress(tides, {
      positionSeconds: 1800,
      durationSeconds: 1800,
      finished: true,
      dismissed: false,
    });
    yield* finish;
    yield* phone.refresh;
    yield* phone.playBook("tides");
    yield* phone.settle;
    yield* server.setOnline(false);
    yield* phone.listen(50);
    yield* phone.playAlbum(album);
    yield* phone.settle;
    yield* TestClock.adjust(MINUTE);
    yield* server.setOnline(true);
    yield* finish;

    const again = yield* openDevice(server, storage);
    yield* TestClock.adjust(MINUTE);
    yield* again.refresh;
    expect(yield* source.readProgress(tides)).toMatchObject({ finished: true });
    expect(parkedIn(again)).toEqual([]);
  }),
);

it.effect("says that it is still looking for what was played before", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playBook("tides");
    yield* app.listen(7);
    yield* app.settle;

    const slow: StorageService = {
      ...storage,
      read: (key) =>
        key.key === "books/places"
          ? Effect.delay(storage.read(key), "1 second")
          : storage.read(key),
    };
    const again = yield* openApp(slow);
    expect(again.state()).toMatchObject({ isLooking: true, book: undefined });
    yield* TestClock.adjust("1 second");
    yield* again.settle;
    expect(again.state()).toMatchObject({ isLooking: false, book: { id: "tides" } });
  }),
);

it.effect("a Place stays as it is until something is heard", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { playBook, seek, pause, play, listen, player, settle } = app;
    yield* playBook("tides");
    yield* seek(600);
    yield* pause;
    yield* settle;
    // As when the server can't be reached.
    for (const back of [10, 10, 10, 30]) {
      yield* TestClock.adjust(back === 30 ? 60 * MINUTE : 2 * MINUTE);
      yield* play;
      yield* settle;
      expect(yield* player.snapshot).toMatchObject({ positionSeconds: 600 - back });
      yield* pause;
      yield* settle;
    }
    yield* play;
    yield* listen(3);
    yield* pause;
    yield* settle;
    yield* TestClock.adjust(2 * MINUTE);
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ positionSeconds: 563 });
  }),
);

it.effect("another speed doesn't count as listening", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, seek, pause, play, setSpeed, player, settle } = yield* openToKill(storage);
    yield* playBook("tides");
    yield* seek(600);
    yield* pause;
    yield* TestClock.adjust(120 * MINUTE);
    yield* setSpeed(1.5);
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ positionSeconds: 570, speed: 1.5 });
    yield* pause;
    yield* settle;

    const again = yield* openApp(storage, { progress: heardElsewhere(2000, 60 * MINUTE) });
    yield* again.settle;
    yield* again.setSpeed(1.2);
    yield* again.play;
    expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 1970, speed: 1.2 });
  }),
);

it.effect("a dismissed way back doesn't return with the next Chapter", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { playBook, listen, seek, goToChapter, notices, notice, state, settle } = app;
    yield* playBook("tides");
    yield* seek(100);
    yield* goToChapter(2);
    yield* notices.dismiss(notice()?.id ?? -1);
    yield* listen(10);
    yield* goToChapter(1);
    yield* notices.act(notice()?.id ?? -1);
    yield* settle;
    expect(state().player.positionSeconds).toBe(2410);
  }),
);

it.effect("damaged Places are told once, and never stand in for the server's", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, listen, settle } = yield* openToKill(storage);
    yield* playBook("tides");
    yield* listen(20);
    yield* settle;
    yield* storage.write([{ area: "places", key: "books/places", value: "[{" }]);

    const again = yield* openToKill(storage, { progress: heardElsewhere(1000, 1) });
    yield* again.settle;
    expect(again.notice()?.type).toBe("places-damaged");
    yield* again.playBook("light");
    yield* again.playBook("tides");
    expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 970 });
    yield* again.settle;

    const third = yield* openApp(storage);
    yield* third.settle;
    expect(third.notice()).toBeUndefined();
  }),
);

it.effect("Places that couldn't be read once are still there afterwards", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openToKill(storage);
    yield* first.playBook("tides");
    yield* first.seek(600);
    yield* first.pause;
    yield* first.settle;

    let failures = 1;
    const flaky: StorageService = {
      ...storage,
      read: (at) =>
        at.key === "books/places" && failures-- > 0
          ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
          : storage.read(at),
    };
    const second = yield* openToKill(flaky);
    yield* second.playBook("light");
    yield* second.listen(20);
    yield* second.settle;

    const third = yield* openApp(storage);
    yield* third.playBook("tides");
    expect(yield* third.player.snapshot).toMatchObject({ positionSeconds: 600 });
  }),
);

it.effect("a Book that changed on the server goes on with its new Chapters", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, listen, settle } = yield* openToKill(storage);
    yield* playBook("tides");
    yield* listen(20);
    yield* settle;

    const changed = book("tides", { chapters: [{ title: "All of it", startSeconds: 0 }] });
    const again = yield* openApp(storage, { books: [changed] });
    yield* again.settle;
    yield* again.play;
    expect(again.state().book?.chapters).toEqual(changed.chapters);
  }),
);

it.effect("another account sees neither the Book nor its Place", () =>
  Effect.gen(function* () {
    const { playBook, listen, connection, player, state, settle } = yield* openApp(
      yield* makePretendStorage,
    );
    yield* playBook("tides");
    yield* listen(20);
    connection.setState({ source: { ...account, username: "Zoë" } });
    yield* settle;
    expect(state()).toMatchObject({ book: undefined, player: { status: "idle" } });
    expect(state().bookPlaces.size).toBe(0);
    expect((yield* player.snapshot).status).toBe("paused");
    connection.setState({ source: account });
    yield* settle;
    yield* playBook("tides");
    expect(yield* player.snapshot).toMatchObject({ positionSeconds: 20 });
  }),
);

it.effect("another account sees nothing that was Parked, and the first one finds it again", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playBook("tides");
    yield* app.listen(6);
    yield* app.playAlbum(album);
    yield* app.listen(3);
    yield* app.playEpisode("pilot");
    yield* app.listen(7);
    app.connection.setState({ source: { ...account, username: "Zoë" } });
    yield* app.settle;
    expect(app.state()).toMatchObject({ queue: undefined, episode: undefined, parked: [] });
    app.connection.setState({ source: account });
    yield* app.settle;
    const { state } = app;
    expect(ids(state().queue ?? [])).toEqual(["1", "2", "3"]);
    expect(state().player).toMatchObject({ status: "paused", positionSeconds: 3 });
    expect(parkedIn(app)).toEqual(["pilot@7", "tides@6"]);
    yield* app.play;
    yield* app.listen(1);

    // The Queue is what was played last, also after a restart.
    const again = yield* openApp(storage);
    yield* again.settle;
    expect(again.state().player).toMatchObject({ item: { id: "1" } });
    expect(parkedIn(again)).toEqual(["pilot@7", "tides@6"]);
  }),
);

it.effect("every Episode keeps its own Place, and its Show, also after the app was killed", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { playBook, playEpisode, listen, seek, pause, settle } = yield* openToKill(storage);
    yield* playEpisode("pilot");
    yield* seek(600);
    yield* playBook("tides");
    yield* listen(20);
    yield* playEpisode("slack");
    yield* listen(30);
    yield* pause;
    yield* settle;

    const again = yield* openApp(storage);
    yield* again.settle;
    expect(again.state()).toMatchObject({
      book: undefined,
      episode: { id: "slack", show: { id: "tide", title: "Show tide" } },
      player: { status: "paused", positionSeconds: 30, item: { id: "slack", medium: "podcast" } },
    });
    yield* again.playEpisode("pilot");
    expect(yield* again.player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "pilot", showId: "signal" },
      positionSeconds: 600,
    });
    yield* again.playBook("tides");
    expect(again.state()).toMatchObject({ book: { id: "tides" }, episode: undefined });
    expect(yield* again.player.snapshot).toMatchObject({ positionSeconds: 20 });
  }),
);

it.effect(
  "the lists of Shows follow an Episode at once, also while the server can't be reached",
  () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const app = yield* openToKill(storage);
      const { shows } = app;
      const others = shows.episodesOf("tide");
      yield* app.playEpisode("pilot");
      yield* app.seek(450);
      expect(shows.episode("pilot")?.heard).toEqual({
        finished: false,
        share: 0.25,
        secondsLeft: 1350,
        lastHeardAt: 0,
      });
      expect(ids(shows.unfinished())).toEqual(["pilot"]);

      yield* app.markFinished({ kind: "episode", id: "pilot" }, true);
      expect(shows.episode("pilot")?.heard?.finished).toBe(true);
      expect(ids(shows.unfinished())).toEqual([]);
      expect(ids(shows.episodesOf("signal", true))).toEqual(["tenth"]);

      // One that isn't played, and that the library may not have shown yet.
      yield* app.markFinished({ kind: "episode", id: "tenth" }, true);
      expect(ids(shows.episodesOf("signal", true))).toEqual([]);
      yield* app.markFinished({ kind: "episode", id: "pilot" }, false);
      expect(shows.episode("pilot")?.heard).toBeUndefined();
      expect(ids(shows.episodesOf("signal", true))).toEqual(["pilot"]);
      expect(shows.episodesOf("tide")).toBe(others);
      yield* app.settle;

      const again = yield* openApp(storage);
      yield* again.settle;
      expect(ids(again.shows.episodesOf("signal", true))).toEqual(["pilot"]);
    }),
);

it.effect("Audiobookshelf gets an Episode's Place and its end", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    const app = yield* openApp(yield* makePretendStorage, { progressSource: source });
    const read = source.readProgress({ kind: "episode", id: "pilot", showId: "signal" });
    yield* app.playEpisode("pilot");
    yield* app.listen(7);
    yield* app.pause;
    yield* app.settle;
    expect(yield* read).toMatchObject({ showId: "signal", positionSeconds: 7, finished: false });
    yield* app.seek(1797);
    yield* app.play;
    yield* app.listen(4);
    expect(app.state().player.status).toBe("ended");
    expect(yield* read).toMatchObject({ positionSeconds: 1800, finished: true });
  }),
);

it.effect("an Episode that was heard on another device goes on from there", () =>
  Effect.gen(function* () {
    const progress = new Map([
      [
        "pilot",
        {
          id: "episode/pilot",
          positionSeconds: 1000,
          updatedAt: 60 * MINUTE,
          finished: false,
          dismissed: false,
        },
      ],
    ]);
    const { playEpisode, player } = yield* openApp(yield* makePretendStorage, { progress });
    yield* playEpisode("pilot");
    expect(yield* player.snapshot).toMatchObject({ positionSeconds: 970 });
  }),
);

it.effect("each Show keeps its own speed, and the others follow the one in Settings", () =>
  Effect.gen(function* () {
    const { playBook, playEpisode, setSpeed, setShowSpeed, settings, state, settle } =
      yield* openApp(yield* makePretendStorage);
    settings.setState({ showSpeed: 1.3 });
    yield* playEpisode("pilot");
    yield* settle;
    expect(state().player.speed).toBe(1.3);
    yield* setSpeed(2);
    yield* playEpisode("slack");
    yield* settle;
    expect(state().player.speed).toBe(1.3);
    yield* playEpisode("tenth");
    yield* settle;
    expect(state().player.speed).toBe(2);
    // On the Show's page, while one of its Episodes plays.
    yield* setShowSpeed("signal", 1.5);
    yield* setShowSpeed("tide", 0.8);
    settings.setState({ showSpeed: 1 });
    yield* settle;
    expect(state().player.speed).toBe(1.5);
    expect(state().showSpeeds).toEqual(
      new Map([
        ["signal", 1.5],
        ["tide", 0.8],
      ]),
    );
    yield* playBook("tides");
    yield* settle;
    expect(state().player.speed).toBe(1);
  }),
);

it.effect("buttons skip in an Episode by the lengths for Shows", () =>
  Effect.gen(function* () {
    const { playBook, playEpisode, press, settings, seek, state, settle } = yield* openApp(
      yield* makePretendStorage,
    );
    settings.setState({ showBackSeconds: 10, showForwardSeconds: 60 });
    yield* playEpisode("pilot");
    yield* seek(100);
    yield* press({ type: "skip-forward" });
    yield* settle;
    expect(state().player.positionSeconds).toBe(160);
    settings.setState({ showBackSeconds: 45 });
    yield* settle;
    yield* press({ type: "previous" });
    yield* settle;
    expect(state().player.positionSeconds).toBe(115);
    yield* playBook("tides");
    expect(state().player.item?.skips).toEqual({ backSeconds: 15, forwardSeconds: 30 });
  }),
);

/** Three dated Episodes of one Show, not in order, one without a date, and one of another Show. */
const datedFeeds: ReadonlyArray<Show> = [
  {
    ...showOf("daily", []),
    episodes: [
      episode("third", "daily", 3000),
      episode("bonus", "daily"),
      episode("first", "daily", 1000),
      episode("second", "daily", 2000),
    ],
  },
  { ...showOf("weekly", []), episodes: [episode("special", "weekly", 500)] },
];
const lined = (id: string, showId = "daily") => ({ id, showId, libraryId: "library" });

/** An app that is signed in to a server which keeps Up Next. */
const openWithUpNext = Effect.fnUntraced(function* (
  storage: StorageService,
  upNext: ReadonlyArray<ReturnType<typeof lined>>,
  options: Parameters<typeof openApp>[1] = {},
) {
  const source = (yield* makePretendServer).booksAndShows();
  yield* signIn(source);
  for (const one of upNext) yield* source.changeUpNext({ kind: "add", episode: one, at: "last" });
  const { readUpNext, changeUpNext } = source;
  const upNextSource = { readUpNext, changeUpNext };
  const app = yield* openApp(storage, { feeds: datedFeeds, upNextSource, ...options });
  const linedUp = () => ids(app.upNext?.state.getState() ?? []);
  const loaded = yield* Deferred.make<void>();
  app.upNext?.state.subscribe((episodes) => {
    if (episodes?.length === upNext.length) Deferred.doneUnsafe(loaded, Effect.void);
  });
  yield* Deferred.await(loaded);
  return {
    ...app,
    source,
    linedUp,
    /** Plays an Episode, or what is played, from just before its end to past it. */
    hearOut: Effect.fnUntraced(function* (episodeId?: string) {
      if (episodeId !== undefined) yield* app.playEpisode(episodeId);
      yield* app.seek((app.state().player.item?.durationSeconds ?? 0) - 2);
      yield* app.listen(3);
    }),
  };
});

it.effect("an Episode that ends leaves Up Next, and the first one there plays", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, [
      lined("special", "weekly"),
      lined("first"),
      lined("third"),
    ]);
    yield* app.hearOut("first");
    expect(app.state()).toMatchObject({
      episode: { id: "special" },
      player: { status: "playing" },
    });
    expect(app.linedUp()).toEqual(["special", "third"]);
    expect(ids(yield* app.source.readUpNext)).toEqual(["special", "third"]);
    yield* app.hearOut();
    expect(app.state().episode?.id).toBe("third");
    expect(app.linedUp()).toEqual(["third"]);
  }),
);

it.effect("without Up Next, the Show's next newer unfinished Episode plays from its Place", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, []);
    yield* app.markFinished({ kind: "episode", id: "second" }, true);
    yield* app.playEpisode("third");
    yield* app.seek(600);
    yield* app.hearOut("first");
    expect(app.state()).toMatchObject({
      episode: { id: "third" },
      player: { status: "playing" },
    });
    expect(app.state().player.positionSeconds).toBeGreaterThanOrEqual(600);
    // Nothing newer is left. The undated one can't be told to be newer.
    yield* app.hearOut();
    expect(app.state()).toMatchObject({ episode: { id: "third" }, player: { status: "ended" } });
    yield* app.hearOut("bonus");
    expect(app.state()).toMatchObject({ episode: { id: "bonus" }, player: { status: "ended" } });
  }),
);

it.effect("auto-play can be off for one Show, also after a restart, and Up Next still plays", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const before = yield* openWithUpNext(storage, []);
    yield* before.setAutoPlay("daily", false);
    yield* before.settle;

    const app = yield* openWithUpNext(storage, [lined("special", "weekly")]);
    expect(app.state().showsWithoutAutoPlay).toEqual(new Set(["daily"]));
    yield* app.hearOut("first");
    expect(app.state().episode?.id).toBe("special");
    yield* app.hearOut();
    yield* app.hearOut("first");
    expect(app.state()).toMatchObject({ episode: { id: "first" }, player: { status: "ended" } });
    yield* app.setAutoPlay("daily", true);
    yield* app.hearOut("first");
    expect(app.state().episode?.id).toBe("second");
  }),
);

it.effect("nothing starts when a paused Episode is moved to its end or marked as finished", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, [lined("first"), lined("third")]);
    yield* app.playEpisode("first");
    yield* app.pause;
    yield* app.markFinished({ kind: "episode", id: "first" }, true);
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: { id: "first" }, player: { status: "ended" } });
    expect(app.linedUp()).toEqual(["third"]);
    // While it plays, it is as if it had ended.
    yield* app.playEpisode("second");
    yield* app.markFinished({ kind: "episode", id: "second" }, true);
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: { id: "third" }, player: { status: "playing" } });
  }),
);

/** What is offered to carry on with, and where each goes on. */
const offersIn = ({ state }: Pick<Effect.Success<ReturnType<typeof openApp>>, "state">) =>
  state().offers.map((offer) => {
    const { id } =
      offer.medium === "music"
        ? offer.track
        : offer.medium === "audiobook"
          ? offer.book
          : offer.episode;
    return `${id}@${offer.positionSeconds}${offer.isNext ? " next" : ""}`;
  });
const inAtlas = (id: string, sequence?: string) =>
  book(id, {
    series: [{ title: "The Atlas", ...(sequence === undefined ? {} : { sequence }) }],
  });
const atlas = [
  inAtlas("two", "2"),
  inAtlas("ten", "10"),
  inAtlas("one", "1"),
  inAtlas("loose"),
  inAtlas("three", "3"),
  book("alone"),
];

it.effect("a finished Book offers the next one in its series, then what is Parked", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, [], { books: atlas });
    yield* app.playAlbum(album);
    yield* app.listen(3);
    yield* app.playEpisode("special");
    yield* app.listen(4);
    yield* app.markFinished({ kind: "book", id: "two" }, true);
    yield* app.playBook("one");
    yield* app.listen(1);
    expect(offersIn(app)).toEqual([]);
    yield* app.hearOut();
    expect(app.state()).toMatchObject({ book: { id: "one" }, player: { status: "ended" } });
    expect(offersIn(app)).toEqual(["three@0 next", "special@4", "1@3"]);
    expect(app.state().offers[0]).toMatchObject({ series: { title: "The Atlas", sequence: "3" } });
    // They never start by themselves.
    yield* app.listen(60);
    expect(app.state().player.status).toBe("ended");

    // What wasn't chosen is Parked as before.
    yield* app.resume("audiobook");
    expect(app.state()).toMatchObject({ book: { id: "three" }, player: { status: "playing" } });
    expect(offersIn(app)).toEqual([]);
    expect(parkedIn(app)).toEqual(["special@4", "1@3"]);

    // Nothing comes after the last one, or after one that has no number or no series.
    for (const id of ["ten", "loose", "alone"]) {
      yield* app.playBook(id);
      yield* app.hearOut();
      expect(offersIn(app)).toEqual(["special@4", "1@3"]);
    }
  }),
);

it.effect(
  "a finished Queue offers what is Parked, the latest first, and is Parked at its start",
  () =>
    Effect.gen(function* () {
      const app = yield* openApp(yield* makePretendStorage);
      yield* app.playEpisode("pilot");
      yield* app.listen(6);
      yield* app.playBook("tides");
      yield* app.listen(7);
      yield* app.playAlbum(album);
      yield* app.listen(181);
      expect(app.state().player.status).toBe("ended");
      expect(offersIn(app)).toEqual(["tides@7", "pilot@6"]);
      yield* app.resume("podcast");
      expect(app.state()).toMatchObject({
        episode: { id: "pilot" },
        player: { status: "playing" },
      });
      expect(offersIn(app)).toEqual([]);
      expect(parkedIn(app)).toEqual(["1@0", "tides@7"]);
    }),
);

it.effect(
  "an Episode that nothing follows offers what is Parked, or first what couldn't play",
  () =>
    Effect.gen(function* () {
      const app = yield* openWithUpNext(yield* makePretendStorage, []);
      yield* app.playBook("tides");
      yield* app.listen(5);
      yield* app.hearOut("third");
      expect(offersIn(app)).toEqual(["tides@5"]);

      yield* app.playEpisode("first");
      yield* app.pause;
      yield* app.markFinished({ kind: "episode", id: "first" }, true);
      expect(offersIn(app)).toEqual(["second@0 next", "tides@5"]);
      yield* app.resume("podcast");
      expect(app.state()).toMatchObject({
        episode: { id: "second" },
        player: { status: "playing" },
      });
    }),
);

it.effect("what follows an Episode isn't also offered while it is about to play", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, []);
    const offered: Array<unknown> = [];
    app.subscribe(({ offers }) => offered.push(...offers));
    yield* app.hearOut("first");
    expect(app.state().episode?.id).toBe("second");
    yield* app.markFinished({ kind: "episode", id: "second" }, true);
    yield* app.settle;
    expect(app.state().episode?.id).toBe("third");
    expect(offered).toEqual([]);
  }),
);

it.effect.each(["Book", "Queue"] as const)(
  "the offers after a %s are still there when the app was killed",
  (ended) =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const app = yield* openToKill(storage, { books: atlas });
      yield* app.playEpisode("pilot");
      yield* app.listen(6);
      if (ended === "Queue") yield* app.playAlbum(album);
      else {
        yield* app.playBook("one");
        yield* app.seek(3500);
      }
      yield* app.listen(181);
      const offers = offersIn(app);
      expect(offers).toEqual(ended === "Queue" ? ["pilot@6"] : ["two@0 next", "pilot@6"]);

      const again = yield* openApp(storage, { books: atlas });
      yield* again.settle;
      expect(offersIn(again)).toEqual(offers);
      expect(playerCover(again.state())?.library).toBe("books");
      expect(again.state().player.status).toBe("ended");
      // It starts over, as it would have before.
      yield* again.play;
      expect(again.state().player).toMatchObject({
        status: "playing",
        index: 0,
        positionSeconds: 0,
      });
      expect(offersIn(again)).toEqual([]);
      expect(playerCover(again.state())?.library).toBe(ended === "Queue" ? "music" : "books");
    }),
);

it.effect("a finished Book can still be opened at a Chapter after a restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playBook("tides");
    yield* app.seek(3598);
    yield* app.listen(3);
    const again = yield* openApp(storage);
    yield* again.settle;
    yield* again.goToChapter(1);
    expect(again.state().player).toMatchObject({ status: "paused", positionSeconds: 1200 });
  }),
);

it.effect(
  "an Episode that was finished elsewhere leaves Up Next, unless it was put back there",
  () =>
    Effect.gen(function* () {
      const app = yield* openWithUpNext(yield* makePretendStorage, [
        lined("first"),
        lined("third"),
      ]);
      yield* app.tellFinished("first");
      expect(app.linedUp()).toEqual(["third"]);

      yield* app.markFinished({ kind: "episode", id: "second" }, true);
      yield* app.editUpNext({ kind: "add", episode: lined("second"), at: "last" });
      yield* app.tellFinished("second");
      expect(app.linedUp()).toEqual(["third", "second"]);
    }),
);

it.effect("an Episode moved to its end before it was loaded has ended", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const before = yield* openToKill(storage, { feeds: datedFeeds });
    yield* before.playEpisode("first");
    yield* before.listen(20);

    const app = yield* openWithUpNext(storage, [lined("first"), lined("third")]);
    expect(app.state()).toMatchObject({ episode: { id: "first" }, player: { status: "paused" } });
    yield* app.seek(app.state().player.item?.durationSeconds ?? 0);
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: { id: "first" }, player: { status: "ended" } });
    expect(app.linedUp()).toEqual(["third"]);
    expect(offersIn(app)).toEqual(["third@0 next"]);
  }),
);

it.effect("sleeping at the end of an Episode keeps it current and resumes 30 seconds back", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    const app = yield* openWithUpNext(yield* makePretendStorage, [lined("first"), lined("third")], {
      progressSource: source,
    });
    yield* app.playEpisode("first");
    yield* app.seek(1795);
    yield* app.setSleepTimer("episode");
    yield* app.listen(5);
    expect(app.state()).toMatchObject({
      episode: { id: "first" },
      player: { status: "paused", positionSeconds: 1800 },
      sleepTimer: undefined,
      offers: [],
    });
    expect(app.linedUp()).toEqual(["first", "third"]);
    const remote = yield* source.readProgress({ kind: "episode", id: "first", showId: "daily" });
    expect(remote).toMatchObject({ finished: false });
    expect(remote?.positionSeconds).toBeGreaterThan(1799.99);
    expect(remote?.positionSeconds).toBeLessThan(1800);
    yield* app.play;
    yield* app.settle;
    expect(app.state().player).toMatchObject({ status: "playing", positionSeconds: 1770 });
  }),
);

it.effect("seeking to the end of a restored Track cancels its timer before the player loads", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const before = yield* openToKill(storage);
    yield* before.playAlbum(album);
    yield* before.listen(1);
    yield* before.pause;
    yield* before.settle;
    const app = yield* openApp(storage);
    yield* app.setSleepTimer("track");
    yield* app.settle;
    expect(app.state().sleepTimer?.kind).toBe("track");
    yield* app.seek(60);
    yield* app.settle;
    expect(app.state()).toMatchObject({
      player: { status: "paused", positionSeconds: 60 },
      sleepTimer: undefined,
    });
  }),
);

it.effect("a changed minute timer uses the new deadline and a sleep pause survives restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openToKill(storage);
    yield* app.playBook("tides");
    yield* app.seek(90);
    yield* app.setSleepTimer(1);
    yield* TestClock.adjust("30 seconds");
    yield* app.setSleepTimer(2);
    yield* TestClock.adjust("30 seconds");
    expect(app.state()).toMatchObject({ player: { status: "playing" }, sleepTimeLeft: 90 });
    yield* app.setSleepTimer("off");
    yield* TestClock.adjust("90 seconds");
    expect(app.state().player.status).toBe("playing");
    yield* app.setSleepTimer(1);
    yield* TestClock.adjust("1 minute");
    expect(app.state()).toMatchObject({
      player: { status: "paused", positionSeconds: 90 },
      sleepTimer: undefined,
    });
    yield* app.settle;
    const reopened = yield* openApp(storage);
    yield* reopened.play;
    yield* reopened.settle;
    expect(reopened.state().player).toMatchObject({ status: "playing", positionSeconds: 60 });
  }),
);

/** The answers about Places wait until the test lets them through. */
const withSlowPlaces = Effect.fnUntraced(function* (
  source: ReturnType<Effect.Success<typeof makePretendServer>["booksAndShows"]>,
) {
  yield* signIn(source);
  let isSlow = false;
  const answer = yield* Deferred.make<void>();
  return {
    slowDown: () => {
      isSlow = true;
    },
    answer: Effect.andThen(Deferred.succeed(answer, undefined), TestClock.adjust(0)),
    source: {
      ...source,
      readProgress: (item: Parameters<typeof source.readProgress>[0]) =>
        Effect.suspend(() => (isSlow ? Deferred.await(answer) : Effect.void)).pipe(
          Effect.andThen(source.readProgress(item)),
        ),
    },
  };
});

it.effect("going back in an Episode that has just ended keeps the next one from playing", () =>
  Effect.gen(function* () {
    const slow = yield* withSlowPlaces((yield* makePretendServer).booksAndShows());
    const app = yield* openWithUpNext(yield* makePretendStorage, [], {
      progressSource: slow.source,
    });
    yield* app.playEpisode("first");
    yield* app.seek((app.state().player.item?.durationSeconds ?? 0) - 1);
    slow.slowDown();
    yield* app.advance(1);
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: { id: "first" }, player: { status: "ended" } });
    yield* app.seek(30);
    yield* slow.answer;
    yield* app.listen(2);
    expect(app.state().episode?.id).toBe("first");
    expect(app.state().player.positionSeconds).toBeGreaterThanOrEqual(30);
  }),
);

it.effect("an Episode marked as finished while it ends is still followed by the next one", () =>
  Effect.gen(function* () {
    const slow = yield* withSlowPlaces((yield* makePretendServer).booksAndShows());
    const app = yield* openWithUpNext(yield* makePretendStorage, [], {
      progressSource: slow.source,
    });
    yield* app.playEpisode("first");
    yield* app.seek((app.state().player.item?.durationSeconds ?? 0) - 1);
    slow.slowDown();
    const marking = yield* Effect.forkChild(
      app.markFinished({ kind: "episode", id: "first" }, true),
      { startImmediately: true },
    );
    yield* app.advance(1);
    yield* app.settle;
    yield* slow.answer;
    yield* Fiber.join(marking);
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: { id: "second" }, player: { status: "playing" } });
  }),
);

it.effect("an Episode finished elsewhere also leaves Up Next when that is read later", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    for (const id of ["first", "third"])
      yield* source.changeUpNext({ kind: "add", episode: lined(id), at: "last" });
    const answer = yield* Deferred.make<void>();
    const app = yield* openApp(yield* makePretendStorage, {
      feeds: datedFeeds,
      upNextSource: {
        ...source,
        readUpNext: Effect.andThen(Deferred.await(answer), source.readUpNext),
      },
    });
    yield* app.tellFinished("first");
    yield* Deferred.succeed(answer, undefined);
    yield* app.settle;
    expect(ids(app.upNext?.state.getState() ?? [])).toEqual(["third"]);
    // Much later, it was lined up to be heard again.
    yield* app.tellFinished("second");
    yield* TestClock.adjust("2 minutes");
    yield* app.editUpNext({ kind: "add", episode: lined("second"), at: "last" });
    yield* app.settle;
    expect(ids(app.upNext?.state.getState() ?? [])).toEqual(["third", "second"]);
  }),
);

it.effect("an Episode heard again elsewhere after it was finished here leaves Up Next", () =>
  Effect.gen(function* () {
    const source = (yield* makePretendServer).booksAndShows();
    yield* signIn(source);
    const progress = new Map<string, KeptProgress>();
    const app = yield* openWithUpNext(yield* makePretendStorage, [], {
      progressSource: source,
      progress,
    });
    const first = { kind: "episode", id: "first", showId: "daily" } as const;
    const know = Effect.gen(function* () {
      const read = yield* source.readProgress(first);
      if (read) progress.set("first", { ...read, id: progressId(first) });
    });
    yield* app.markFinished(first, true);
    yield* app.settle;
    yield* app.editUpNext({ kind: "add", episode: lined("first"), at: "last" });
    // The server only repeats what it heard from here.
    yield* know;
    yield* app.tellFinished("first");
    expect(app.linedUp()).toEqual(["first"]);

    yield* TestClock.adjust("1 hour");
    yield* source.saveProgress(first, {
      positionSeconds: 1800,
      durationSeconds: 1800,
      finished: true,
      dismissed: false,
    });
    yield* know;
    yield* app.tellFinished("first");
    expect(app.linedUp()).toEqual([]);
  }),
);

it.effect("a next Episode that was Dismissed is offered, because it would also play", () =>
  Effect.gen(function* () {
    const app = yield* openWithUpNext(yield* makePretendStorage, []);
    yield* app.playEpisode("second");
    yield* app.listen(20);
    yield* app.playBook("tides");
    yield* app.dismiss("podcast");
    yield* app.playEpisode("first");
    yield* app.pause;
    yield* app.markFinished({ kind: "episode", id: "first" }, true);
    expect(offersIn(app)[0]).toBe("second@20 next");
  }),
);

it.effect("a finished Episode that couldn't leave Up Next leaves it with the next one", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    let isFull = false;
    const app = yield* openWithUpNext(
      {
        ...storage,
        write: (changes) =>
          isFull && changes.some(({ key }) => key.includes("up-next"))
            ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
            : storage.write(changes),
      },
      [lined("first"), lined("second"), lined("third")],
    );
    isFull = true;
    yield* app.hearOut("first");
    expect(app.state().episode?.id).toBe("second");
    expect(app.linedUp()).toEqual(["first", "second", "third"]);
    isFull = false;
    yield* app.hearOut();
    expect(app.state().episode?.id).toBe("third");
    yield* app.settle;
    expect(app.linedUp()).toEqual(["third"]);
    // Lined up again, it plays again.
    yield* app.editUpNext({ kind: "add", episode: lined("first"), at: "last" });
    yield* app.hearOut();
    expect(app.state().episode?.id).toBe("first");
  }),
);

it.effect("Parking the Queue saves it for the other devices, and a Parked one can give way", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServerWith([...album, track("4")]);
    const source = server.music();
    yield* source.signIn(
      account.address,
      { kind: "api-key", key: Redacted.make("fixture-key") },
      () => Effect.void,
    );
    const app = yield* openApp(yield* makePretendStorage, { musicSource: source });
    const saved = () => {
      const last = server.queueSaves().at(-1);
      return `${last?.device}: ${ids(last?.tracks ?? []).join(" ")} @${last?.positionSeconds}`;
    };
    yield* app.playAlbum(album, 0);
    yield* app.listen(7);
    yield* app.playBook("tides");
    yield* app.settle;
    expect(saved()).toBe("Soundfold on Pixel 9: 1 2 3 @7");

    // Added while the Book plays, so the server doesn't hear of it.
    yield* app.add([track("4")], "last");
    yield* app.listen(40);
    expect(saved()).toBe("Soundfold on Pixel 9: 1 2 3 @7");
    yield* app.resume("music");
    yield* app.settle;
    expect(saved()).toBe("Soundfold on Pixel 9: 1 2 3 4 @7");

    yield* app.playBook("tides");
    yield* app.add([track("4")], "last");
    yield* app.listen(1);
    yield* source.saveQueue({
      trackIds: ["2", "3"],
      index: 1,
      positionSeconds: 30,
      device: "Another app",
    });
    yield* app.resume("music");
    yield* app.settle;
    expect(ids(app.state().queue ?? [])).toEqual(["2", "3"]);
    expect(app.state().player).toMatchObject({ status: "playing", index: 1, positionSeconds: 30 });
    expect(app.state().recentQueues.map(({ trackCount }) => trackCount)).toEqual([5]);
  }),
);

it.effect("Tracks that the server lost leave the Parked Queue", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage);
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.playBook("tides");
    yield* app.removeTracks("1");
    expect(parkedIn(app)).toEqual(["2@3"]);
    expect(app.notice()).toBeUndefined();
    yield* app.removeTracks("2");
    expect(parkedIn(app)).toEqual(["3@0"]);
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Track 2" });
    yield* app.removeTracks("3");
    expect(parkedIn(app)).toEqual([]);
    expect(app.state().player.status).toBe("playing");
    expect(parkedIn(yield* openApp(storage))).toEqual([]);
  }),
);

it.effect("a Parked Book that the server lost goes, with a notice", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const gone = new Set<string>();
    const app = yield* openApp(storage, { gone });
    yield* app.playBook("tides");
    yield* app.listen(6);
    yield* app.playAlbum(album);
    expect(parkedIn(app)).toEqual(["tides@6"]);
    gone.add("tides");
    app.library.setState({ version: 1 });
    yield* app.settle;
    expect(parkedIn(app)).toEqual([]);
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Book tides" });
    expect(app.state().player.status).toBe("playing");
    expect(parkedIn(yield* openApp(storage, { gone }))).toEqual([]);
  }),
);

it.effect("a paused Episode that the server lost gives way to the Parked Queue", () =>
  Effect.gen(function* () {
    const gone = new Set<string>();
    const app = yield* openApp(yield* makePretendStorage, { gone });
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.playEpisode("pilot");
    yield* app.listen(6);
    yield* app.pause;
    gone.add("pilot");
    app.library.setState({ version: 1 });
    yield* app.settle;
    expect(app.state()).toMatchObject({ episode: undefined, queue: album, parked: [] });
    expect(app.state().player).toMatchObject({ status: "paused", index: 1, positionSeconds: 3 });
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Episode pilot" });
  }),
);

it.effect("a Book that plays while the server loses it goes on until it is paused", () =>
  Effect.gen(function* () {
    const gone = new Set<string>();
    const app = yield* openApp(yield* makePretendStorage, { gone });
    yield* app.playBook("tides");
    yield* app.listen(6);
    gone.add("tides");
    app.library.setState({ version: 1 });
    yield* app.settle;
    expect(app.state()).toMatchObject({ book: { id: "tides" }, player: { status: "playing" } });
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Book tides" });
    yield* app.listen(2);
    yield* app.pause;
    yield* app.settle;
    expect(app.state()).toMatchObject({ book: undefined, parked: [] });
  }),
);

it.effect("the Place in a Book that the server lost isn't sent over and over", () =>
  Effect.gen(function* () {
    const gone = new Set<string>();
    let asked = 0;
    const missing = new SourceFailure({ reason: "missing" });
    const app = yield* openApp(yield* makePretendStorage, {
      gone,
      progressSource: {
        readProgress: () => Effect.sync(() => void (asked += 1)),
        saveProgress: () =>
          Effect.andThen(
            Effect.sync(() => (asked += 1)),
            Effect.fail(missing),
          ),
      },
    });
    yield* app.playBook("tides");
    yield* app.listen(6);
    yield* app.pause;
    gone.add("tides");
    app.library.setState({ version: 1 });
    yield* app.settle;
    yield* TestClock.adjust("10 minutes");
    const before = asked;
    yield* TestClock.adjust("1 hour");
    expect(asked).toBe(before);
  }),
);

it.effect("a Queue that is Parked while its Track is lost is Parked without that Track", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.playAlbum(album, 1);
    yield* app.listen(3);
    yield* app.removeTracks("2");
    yield* app.playBook("tides");
    yield* app.settle;
    expect(parkedIn(app)).toEqual(["3@0"]);
  }),
);
