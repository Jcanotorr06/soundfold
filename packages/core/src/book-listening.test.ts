import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { BooksOnDevice, type BookSettings } from "./book-places.ts";
import type { KeptProgress } from "./book-views.ts";
import { startCore } from "./core.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import {
  type Book,
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  MusicSource,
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
    progressSource,
  }: {
    readonly owner?: SourceDetails;
    /** What the server last said about each Book. */
    readonly progress?: ReadonlyMap<string, KeptProgress>;
    readonly books?: ReadonlyArray<Book>;
    readonly progressSource?: Pick<BooksAndShowsSourceService, "readProgress" | "saveProgress">;
  } = {},
) {
  const connection = createStore<SourceStatus>(() => ({
    source: owner,
    storageUnavailable: false,
  }));
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const settings = createStore<BookSettings & Pick<Settings, "replayGain">>(() => ({
    replayGain: "automatic",
    bookSpeed: 1,
    bookBackSeconds: 15,
    bookForwardSeconds: 30,
    goBackOnResume: true,
  }));
  const media = { files: [{ url: Redacted.make("fixture://file"), durationSeconds: 60 }] } as const;
  const covers = { shown: () => undefined, load: () => Effect.succeed("device://cover") };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, {
      resolveTrack: () => Effect.succeed(media),
    }),
    Effect.provideService(BooksAndShowsSource, {
      ...progressSource,
      resolveSpoken: () => Effect.succeed(media),
    }),
    Effect.provideService(MusicOnDevice, { connection, covers, storage, settings, notices }),
    Effect.provideService(BooksOnDevice, {
      connection,
      library: {
        covers,
        book: (id) => books.find((one) => one.id === id),
        progress: (id) => progress.get(id),
      },
      storage,
      settings,
      notices,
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
    listen,
    connection,
    settings,
    notices,
    notice: () => notices.state.getState().notice,
    state: core.state.getState,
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
    yield* app.markBookFinished(short.id, true);
    yield* app.settle;
    expect(app.state().player.status).toBe("ended");
    expect(yield* read).toMatchObject({ finished: true });
    yield* app.markBookFinished(short.id, false);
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
];

/** Storage of an app that is killed after so many saves. Whatever it does then never happens. */
function killedAfter(count: number, storage: StorageService): StorageService {
  let done = 0;
  return {
    read: storage.read,
    write: (changes) =>
      Effect.suspend(() => (++done > count ? Effect.never : storage.write(changes))),
  };
}

for (const [at, { why, id, ...place }] of saves.entries()) {
  it.effect(`the Book, its Place and its speed survive being killed after ${why}`, () =>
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
      ])
        yield* Effect.andThen(step, before.settle);

      const { state, player, settle } = yield* openApp(storage);
      yield* settle;
      expect(state()).toMatchObject({
        book: { id },
        player: { status: "paused", item: { id }, ...place },
      });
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
