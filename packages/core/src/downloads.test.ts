import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore, type StoreApi } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { makeDiagnostics } from "./diagnostics.ts";
import { DownloadFailure, type DownloaderService } from "./downloader.ts";
import { startDownloads } from "./downloads.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendDownloader } from "./pretend-downloader.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import { openRecoverableStorage } from "./recoverable-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Book,
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  MusicSource,
  type MusicSourceService,
  SourceFailure,
  type Track,
} from "./sources.ts";
import { type EpisodeInShow, SpokenOnDevice } from "./spoken-places.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: [],
  durationSeconds: 60,
});
const tracks = [track("one"), track("two")];
const playable = { contentType: "audio/mpeg", codec: "mp3" };
const tides: Book = {
  id: "tides",
  title: "The Tides",
  authors: ["Ana"],
  narrators: [],
  series: [],
  durationSeconds: 200,
  parts: [120, 80],
  chapters: [
    { title: "Low", startSeconds: 0 },
    { title: "High", startSeconds: 150 },
  ],
  formats: [playable],
  updatedAt: 1,
};
const waves: EpisodeInShow = {
  id: "waves",
  title: "Waves",
  showId: "sea",
  durationSeconds: 60,
  formats: [playable],
  show: { id: "sea", title: "The Sea" },
};
const book = { kind: "book", id: "tides" } as const;
const episode = { kind: "episode", id: "waves" } as const;
const owner = { address: "https://music.test", username: "ann" };
const signedIn: SourceStatus = { source: owner, remembered: owner, storageUnavailable: false };
const rejected: SourceStatus = {
  source: undefined,
  remembered: owner,
  storageUnavailable: false,
  reachability: {
    failure: "sign-in-required",
    lastReached: undefined,
    showInLibrary: false,
    checking: false,
  },
};
const settle = TestClock.adjust("100 millis");

type Transfer = ReturnType<DownloaderService["transfer"]>;

/** A phone and its server, which outlast the app. */
interface Device {
  storage: StorageService;
  downloader: DownloaderService;
  readonly source: {
    readonly resolveTrack: MusicSourceService["resolveTrack"];
    readonly checkReachability: MusicSourceService["checkReachability"];
  };
  readonly spoken: Pick<
    BooksAndShowsSourceService,
    "resolveOriginals" | "resolveSpoken" | "checkReachability"
  >;
  readonly connection: StoreApi<SourceStatus>;
  /** The Book as the library has it. */
  book: Book;
  /** How often playback opened a session on the server. */
  sessions: number;
  /** What the server says to everything. */
  sourceProblem: SourceFailure["reason"] | undefined;
  contentType: string;
  /** What each attempt does instead of only moving the file, the first one first. */
  readonly attempts: Array<(move: Transfer) => Transfer>;
  /** How often the server was asked for a Track. */
  asked: number;
  readonly transfers: Array<string>;
  readonly keptRunning: Array<string>;
  permissionsAsked: number;
  /** Loses the connection halfway through the first Track. */
  readonly moveHalf: Transfer;
  /** The same for the first file of the Book. */
  readonly moveHalfOfBook: Transfer;
  readonly files: Effect.Effect<ReadonlyArray<string>>;
}

const makeDevice = Effect.gen(function* () {
  const storage = yield* makePretendStorage;
  const { downloader, fixture } = yield* makePretendDownloader(100, 1_000_000);
  const answer = Effect.suspend(() =>
    device.sourceProblem
      ? Effect.fail(new SourceFailure({ reason: device.sourceProblem }))
      : Effect.void,
  );
  const device: Device = {
    storage,
    downloader: {
      ...downloader,
      keepRunning: (work) =>
        Effect.suspend(() => {
          device.keptRunning.push(work ? `${work.finished} of ${work.total}` : "off");
          return downloader.keepRunning(work);
        }),
      transfer: (key, file) =>
        Effect.suspend(() => {
          device.transfers.push(key);
          const move = downloader.transfer(key, file);
          return device.attempts.shift()?.(move) ?? move;
        }),
    },
    source: {
      resolveTrack: (id) =>
        Effect.suspend(() => {
          device.asked += 1;
          const url = Redacted.make(`https://music.test/${id}`);
          const { contentType } = device;
          return Effect.as(answer, { files: [{ url, durationSeconds: 60, contentType }] } as const);
        }),
      checkReachability: answer,
    },
    spoken: {
      resolveOriginals: ({ kind, id }) =>
        Effect.suspend(() => {
          device.asked += 1;
          const fileOf = (durationSeconds: number, index: number) => ({
            url: Redacted.make(`https://books.test/${id}/${index}`),
            durationSeconds,
            ...device.book.formats?.[0],
          });
          const [first = 60, ...others] = kind === "book" ? (device.book.parts ?? []) : [];
          return Effect.as(answer, {
            files: [fileOf(first, 0), ...others.map((length, index) => fileOf(length, index + 1))],
          });
        }),
      resolveSpoken: ({ id }) =>
        Effect.suspend(() => {
          device.asked += 1;
          device.sessions += 1;
          const url = Redacted.make(`https://books.test/session/${id}`);
          return Effect.as(answer, { files: [{ url, durationSeconds: 200 }] });
        }),
      checkReachability: answer,
    },
    connection: createStore<SourceStatus>(() => signedIn),
    book: tides,
    sessions: 0,
    sourceProblem: undefined,
    contentType: "audio/flac",
    attempts: [],
    asked: 0,
    transfers: [],
    keptRunning: [],
    permissionsAsked: 0,
    moveHalf: downloader.transfer("track-one", fixture.lostPartway),
    moveHalfOfBook: downloader.transfer("book-0-2-tides", fixture.lostPartway),
    files: Effect.map(Effect.orDie(downloader.files), (files) =>
      files.map(({ key, url }) => `${key}${url ? "" : " (part)"}`).sort(),
    ),
  };
  return device;
});

/** Starts the app, which ends as if it were killed. */
const openApp = Effect.fnUntraced(function* (device: Device) {
  const scope = yield* Scope.make();
  const app = yield* Effect.gen(function* () {
    const notices = yield* makeNotices;
    const downloads = yield* startDownloads(
      {
        music: { source: device.source, connection: device.connection, storage: device.storage },
        spoken: { source: device.spoken, connection: device.connection, storage: device.storage },
      },
      device.downloader,
      [playable],
      {
        tell: notices.show,
        clearNotice: notices.clear,
        titleOf: ({ kind, id }) => `The ${kind} ${id}`,
        askPermission: Effect.sync(() => void (device.permissionsAsked += 1)),
      },
    );
    const pretend = yield* makePretendPlayer;
    const played: Array<string> = [];
    const library = createStore(() => ({}));
    const core = yield* startCore.pipe(
      Effect.provideService(Player, {
        ...pretend.player,
        prepare: (plan) =>
          pretend.player.prepare({
            ...plan,
            resolve: (item) =>
              Effect.tap(plan.resolve(item), ({ files }) =>
                Effect.sync(() => played.push(...files.map(({ url }) => Redacted.value(url)))),
              ),
          }),
      }),
      Effect.provideService(MusicSource, device.source),
      Effect.provideService(MusicOnDevice, {
        connection: device.connection,
        covers: { shown: () => undefined, load: () => Effect.succeed("") },
        storage: device.storage,
        settings: createStore(() => ({ replayGain: "off" as const })),
        notices,
        deviceName: () => "Pixel 9",
        downloads,
      }),
      Effect.provideService(BooksAndShowsSource, device.spoken),
      Effect.provideService(SpokenOnDevice, {
        connection: device.connection,
        library: {
          books: {
            state: library,
            covers: { shown: () => undefined, load: () => Effect.succeed("") },
            book: (id) => (id === device.book.id ? device.book : undefined),
            nextInSeries: () => undefined,
            progress: () => undefined,
          },
          shows: {
            state: library,
            episode: (id) => (id === waves.id ? waves : undefined),
            nextInShow: () => undefined,
            progress: () => undefined,
            followPlaces: () => {},
            finished: Stream.never,
          },
        },
        storage: device.storage,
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
    // Also waits until what was saved has been read.
    yield* downloads.find({ kind: "track", id: "" });
    yield* downloads.find({ kind: "book", id: "" });
    yield* settle;
    return {
      downloads,
      core,
      played,
      fail: pretend.fail,
      advance: pretend.advance,
      notices,
      state: (id: string) => downloads.trackState(id),
      add: (id: string) => downloads.add({ kind: "track", id }, [id]),
      remove: (id: string) => downloads.remove({ kind: "track", id }),
    };
  }).pipe(Scope.provide(scope));
  return { ...app, kill: Scope.close(scope, Exit.void) };
});

const fails = (reason: DownloadFailure["reason"]) => () =>
  Effect.fail(new DownloadFailure({ reason }));
const noNetwork = fails("no-allowed-network");
/** As for a reply of "200 OK" with an error document. */
const noAudio = fails("unavailable");

const open = Effect.gen(function* () {
  const device = yield* makeDevice;
  return { device, app: yield* openApp(device) };
});

it.effect("plays a Downloaded Track from its file, without asking the server", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* settle;
    expect(app.state("one")).toBe("downloaded");
    expect(app.state("two")).toBeUndefined();
    yield* app.kill;

    for (const problem of ["unreachable", "sign-in-required"] as const) {
      device.sourceProblem = problem;
      device.connection.setState(problem === "sign-in-required" ? rejected : signedIn, true);
      device.asked = 0;
      const later = yield* openApp(device);
      expect(later.state("one")).toBe("downloaded");
      yield* later.core.commands.player.playTracks(tracks, 0);
      expect(later.played).toEqual(["file://track-one"]);
      expect(later.core.state.getState().player.status).toBe("playing");
      expect(device.asked).toBe(0);
      yield* later.kill;
    }
  }),
);

it.effect("goes on playing a Downloaded Queue when the sign-in is rejected", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* app.add("two");
    yield* settle;
    yield* app.core.commands.player.playTracks(tracks, 0);
    device.sourceProblem = "sign-in-required";
    device.connection.setState(rejected, true);
    yield* settle;
    yield* app.core.commands.player.next;
    yield* settle;
    expect(app.played).toEqual(["file://track-one", "file://track-two"]);
    expect(app.core.state.getState().player).toMatchObject({ index: 1, status: "playing" });
  }),
);

it.effect("says whether a Download waits, is under way or is there", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const arrive = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    device.attempts.push((move) =>
      Deferred.await(arrive).pipe(
        Effect.andThen(move),
        Effect.tap(() => Deferred.await(finish)),
      ),
    );
    yield* app.add("one");
    yield* app.add("two");
    yield* settle;
    expect(app.state("one")).toBe("waiting");
    yield* Deferred.succeed(arrive, undefined);
    yield* settle;
    expect([app.state("one"), app.state("two")]).toEqual(["under-way", "waiting"]);
    yield* Deferred.succeed(finish, undefined);
    yield* settle;
    expect([app.state("one"), app.state("two")]).toEqual(["downloaded", "downloaded"]);
    // The system is told how much is left, and that nothing is.
    expect(device.keptRunning.slice(-3)).toEqual(["0 of 2", "1 of 2", "off"]);
    expect(device.permissionsAsked).toBe(1);
  }),
);

it.effect("removes the file with the Download, also halfway", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* settle;
    device.attempts.push((move) => Effect.andThen(move, Effect.never));
    yield* app.add("two");
    yield* settle;
    expect(yield* device.files).toEqual(["track-one", "track-two"]);
    yield* app.remove("two");
    expect(yield* device.files).toEqual(["track-one"]);
    yield* app.remove("one");
    yield* settle;
    expect(yield* device.files).toEqual([]);
    expect([app.state("one"), app.state("two")]).toEqual([undefined, undefined]);
    expect(device.keptRunning.at(-1)).toBe("off");

    yield* app.core.commands.player.playTracks(tracks, 0);
    expect(app.played).toEqual(["https://music.test/one"]);
  }),
);

const album = { kind: "album", id: "album" } as const;
const playlist = { kind: "playlist", id: "playlist" } as const;

it.effect("keeps a file for as long as any Download needs it, and stores it once", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.downloads.add(album, ["one", "two"]);
    yield* app.downloads.add(playlist, ["two", "three", "two"]);
    yield* app.add("one");
    yield* settle;
    expect(device.transfers).toEqual(["track-one", "track-two", "track-three"]);
    yield* app.downloads.remove(album);
    expect(yield* device.files).toEqual(["track-one", "track-three", "track-two"]);
    yield* app.kill;

    const later = yield* openApp(device);
    yield* later.downloads.remove(playlist);
    expect(yield* device.files).toEqual(["track-one"]);
    yield* later.remove("one");
    expect(yield* device.files).toEqual([]);
  }),
);

it.effect("keeps a file that is Downloaded again while an album is being removed", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { downloader } = device;
    const goOn = yield* Deferred.make<void>();
    device.downloader = {
      ...downloader,
      remove: (key) => Effect.andThen(Deferred.await(goOn), downloader.remove(key)),
    };
    const app = yield* openApp(device);
    yield* app.downloads.add(album, ["one", "two"]);
    yield* settle;
    const removing = yield* Effect.forkChild(app.downloads.remove(album));
    yield* settle;
    const adding = yield* Effect.forkChild(app.add("two"));
    yield* Deferred.succeed(goOn, undefined);
    yield* Fiber.join(removing);
    yield* Fiber.join(adding);
    yield* settle;
    expect(app.state("two")).toBe("downloaded");
    expect(yield* device.files).toEqual(["track-two"]);
  }),
);

it.effect("says how far an album is, and removes it halfway", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    expect(app.downloads.progress(album)).toBeUndefined();
    device.attempts.push(
      (move) => move,
      (move) => Effect.andThen(move, Effect.never),
    );
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* settle;
    expect(app.downloads.progress(album)).toMatchObject({ finished: 1, total: 3 });
    yield* app.downloads.remove(album);
    yield* settle;
    expect(app.downloads.progress(album)).toBeUndefined();
    expect(yield* device.files).toEqual([]);
    expect(device.keptRunning.at(-1)).toBe("off");
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* settle;
    expect(app.downloads.progress(album)).toEqual({ finished: 3, total: 3, state: "downloaded" });
  }),
);

it.effect("goes on with the rest of an album when one Track fails", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(() => Effect.fail(new DownloadFailure({ reason: "missing" })));
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* settle;
    expect(app.downloads.progress(album)).toMatchObject({ finished: 2, total: 3, state: "failed" });
  }),
);

it.effect("stops when the phone is full, until the app is opened again", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(
      (move) => move,
      () => Effect.fail(new DownloadFailure({ reason: "space" })),
    );
    yield* app.downloads.add(album, ["one", "two", "three", "four"]);
    yield* TestClock.adjust("1 hour");
    expect(device.transfers).toEqual(["track-one", "track-two"]);
    expect(device.keptRunning.at(-1)).toBe("off");
    yield* app.downloads.setForeground(true);
    yield* settle;
    expect(app.downloads.progress(album)).toMatchObject({ finished: 4, total: 4 });
  }),
);

it.effect("plays at once when an earlier run left many files to remove", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.downloads.add(album, ["one", "two"]);
    yield* settle;
    const { downloader } = device;
    device.downloader = { ...downloader, remove: () => Effect.never };
    yield* app.kill;
    const removing = yield* openApp(device);
    yield* Effect.forkDetach(removing.downloads.remove(album));
    yield* settle;
    yield* Effect.forkDetach(removing.kill);
    const later = yield* openApp(device);
    yield* later.core.commands.player.playTracks(tracks, 0);
    expect(later.played).toEqual(["https://music.test/one"]);
  }),
);

it.effect("doesn't save the whole list again for each Track of a long playlist", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { storage } = device;
    let saved = 0;
    device.storage = {
      ...storage,
      write: (changes) =>
        Effect.suspend(() => {
          for (const { value } of changes) saved += value?.length ?? 0;
          return storage.write(changes);
        }),
    };
    const ids = Array.from({ length: 2000 }, (_, index) => `track-of-a-long-playlist-${index}`);
    const app = yield* openApp(device);
    yield* app.downloads.add(playlist, ids);
    while (device.transfers.length < ids.length) yield* settle;
    expect(saved).toBeLessThan(500_000);
    expect(app.downloads.progress(playlist)).toMatchObject({ finished: 2000, total: 2000 });
  }),
);

/** The app is killed once it has saved this often, and nothing after that reaches the device. */
const dyingAfter = (writes: number, { storage, downloader }: Device) => {
  let left = writes;
  const isDead = () => left <= 0;
  const alive = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E> =>
    Effect.suspend(() => (isDead() ? Effect.never : work));
  return {
    isDead,
    storage: {
      ...storage,
      write: (changes) =>
        alive(Effect.tap(storage.write(changes), () => Effect.sync(() => void (left -= 1)))),
    } satisfies StorageService,
    downloader: {
      ...downloader,
      transfer: (key, file) => alive(downloader.transfer(key, file)),
      remove: (key) => alive(downloader.remove(key)),
    } satisfies DownloaderService,
  };
};

it.effect("leaves no broken Download and no unknown file when it is killed after any save", () =>
  Effect.gen(function* () {
    let kills = 0;
    for (let writes = 1; ; writes += 1) {
      const device = yield* makeDevice;
      const { storage, downloader } = device;
      const dying = dyingAfter(writes, device);
      Object.assign(device, { storage: dying.storage, downloader: dying.downloader });
      const app = yield* openApp(device);
      yield* Effect.forkDetach(
        Effect.andThen(
          app.add("one"),
          Effect.gen(function* () {
            yield* app.downloads.add(album, ["two", "three", "four"]);
            yield* app.downloads.add(playlist, ["four", "five"]);
            yield* app.downloads.addSpoken(tides);
            yield* app.downloads.addSpoken(waves);
            yield* settle;
            yield* app.downloads.remove(book);
            yield* app.downloads.remove(album);
            yield* app.remove("one");
          }),
        ),
      );
      yield* TestClock.adjust("1 second");
      const wasKilled = dying.isDead();
      // What a killed app was still doing never ends, so nothing waits for it.
      yield* Effect.forkDetach(app.kill);

      Object.assign(device, { storage, downloader });
      const later = yield* openApp(device);
      yield* TestClock.adjust("1 second");
      const kept = ["one", "two", "three", "four", "five"].filter((id) => later.state(id));
      expect(kept.every((id) => later.state(id) === "downloaded")).toBe(true);
      const spoken = [
        ...(later.downloads.progress(book) ? ["book-0-2-tides", "book-1-2-tides"] : []),
        ...(later.downloads.progress(episode) ? ["episode-sea~waves"] : []),
      ];
      const files = [...spoken, ...kept.map((id) => `track-${id}`)];
      expect(yield* device.files).toEqual(files.sort());
      yield* later.kill;
      if (!wasKilled) break;
      kills += 1;
    }
    expect(kills).toBeGreaterThanOrEqual(5);
  }),
);

it.effect("finds a file that arrived just before it was killed", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push((move) => Effect.andThen(Effect.ignore(move), Effect.never));
    yield* app.add("one");
    yield* settle;
    yield* app.kill;
    const later = yield* openApp(device);
    yield* settle;
    expect(later.state("one")).toBe("downloaded");
    expect(yield* device.files).toEqual(["track-one"]);
  }),
);

it.effect("carries on with half a file after it was killed", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(() => Effect.andThen(Effect.ignore(device.moveHalf), Effect.never));
    yield* app.add("one");
    yield* settle;
    expect(app.state("one")).toBe("under-way");
    yield* app.kill;
    expect(yield* device.files).toEqual(["track-one (part)"]);

    device.sourceProblem = "unreachable";
    const offline = yield* openApp(device);
    expect(offline.state("one")).toBe("waiting");
    expect(yield* offline.downloads.find({ kind: "track", id: "one" })).toBeUndefined();
    yield* offline.kill;

    device.sourceProblem = undefined;
    const later = yield* openApp(device);
    yield* settle;
    expect(later.state("one")).toBe("downloaded");
    expect(yield* device.files).toEqual(["track-one"]);
  }),
);

it.effect("begins again when the server would now send another kind of file", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(noNetwork, noNetwork);
    yield* app.add("one");
    yield* settle;
    const removed: Array<string> = [];
    const { downloader } = device;
    yield* app.kill;
    device.contentType = "audio/mpeg";
    device.downloader = {
      ...downloader,
      remove: (key) =>
        Effect.andThen(
          Effect.sync(() => removed.push(key)),
          downloader.remove(key),
        ),
    };
    const later = yield* openApp(device);
    yield* settle;
    expect(removed).toEqual(["track-one"]);
    expect(yield* later.downloads.find({ kind: "track", id: "one" })).toMatchObject([
      { contentType: "audio/mpeg" },
    ]);
  }),
);

it.effect("waits for the allowed network without trying", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(noNetwork, noNetwork);
    yield* app.add("one");
    yield* TestClock.adjust("1 hour");
    // The system says that it runs when it is asked to, which can count as one more reason to try.
    const { length } = device.transfers;
    expect(length).toBeLessThanOrEqual(2);
    expect(app.state("one")).toBe("waiting");
    // The network is back, and the system lets the app run again.
    device.attempts.length = 0;
    yield* device.downloader.keepRunning(undefined);
    yield* device.downloader.keepRunning({ finished: 0, total: 1, overCellular: false });
    yield* settle;
    expect(app.state("one")).toBe("downloaded");
  }),
);

it.effect("goes on by itself once the Source is back", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.sourceProblem = "unreachable";
    yield* app.add("one");
    yield* TestClock.adjust("10 minutes");
    expect(app.state("one")).toBe("waiting");
    device.sourceProblem = undefined;
    yield* TestClock.adjust("5 minutes");
    expect(app.state("one")).toBe("downloaded");
  }),
);

it.effect("lets go of a file that can't be had, and goes on with the others", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(noAudio, (move) => move, noAudio, noAudio, noAudio, noAudio);
    yield* app.add("one");
    yield* app.add("two");
    yield* TestClock.adjust("1 hour");
    expect([app.state("one"), app.state("two")]).toEqual(["failed", "downloaded"]);
    expect(device.transfers.filter((key) => key === "track-one")).toHaveLength(5);
    // It no longer keeps the phone awake.
    expect(device.keptRunning.at(-1)).toBe("off");
    // Opening the app again leaves that to the listener.
    yield* app.downloads.setForeground(true);
    yield* settle;
    expect(app.state("one")).toBe("failed");
    yield* app.downloads.tryAgain({ kind: "track", id: "one" });
    yield* settle;
    expect(app.state("one")).toBe("downloaded");
  }),
);

it.effect("keeps what is there when its record is damaged", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* settle;
    yield* app.kill;
    for (const key of yield* device.storage.keys("downloads"))
      yield* device.storage.write([{ area: "downloads", key, value: "{" }]);
    const later = yield* openApp(device);
    expect(later.state("one")).toBe("downloaded");
  }),
);

it.effect("keeps what is there when the whole database was lost", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* app.downloads.addSpoken(tides);
    yield* app.downloads.addSpoken(waves);
    yield* settle;
    yield* app.kill;
    const empty = yield* makePretendStorage;
    const databases = [
      Effect.fail(new StorageFailure({ reason: "damaged" })),
      Effect.succeed(empty),
    ];
    device.storage = yield* openRecoverableStorage(
      {
        open: Effect.suspend(() => databases.shift() ?? Effect.succeed(empty)),
        remove: Effect.void,
      },
      Effect.void,
    );
    const later = yield* openApp(device);
    expect(later.state("one")).toBe("downloaded");
    expect(later.downloads.progress(book)).toMatchObject({ finished: 2, total: 2 });
    expect(later.downloads.progress(episode)).toMatchObject({ finished: 1, total: 1 });
    // After that it is an ordinary record again.
    yield* later.remove("one");
    yield* later.kill;
    expect((yield* openApp(device)).state("one")).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("removes what another account left, without a record of its own", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* settle;
    yield* app.kill;
    device.storage = yield* makePretendStorage;
    const later = yield* openApp(device);
    expect(later.state("one")).toBeUndefined();
    expect(yield* device.files).toEqual([]);
  }),
);

it.effect("still plays from the Source when the phone can't list its files", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    device.downloader = { ...device.downloader, files: Effect.die(new Error("no folder")) };
    const app = yield* openApp(device);
    yield* app.core.commands.player.playTracks(tracks, 0);
    expect(app.played).toEqual(["https://music.test/one"]);
  }),
);

it.effect("lets the phone rest once the only waiting Download is removed", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(noNetwork, noNetwork);
    yield* app.add("one");
    yield* settle;
    expect(device.keptRunning.at(-1)).toBe("0 of 1");
    yield* app.remove("one");
    yield* settle;
    expect(device.keptRunning.at(-1)).toBe("off");
  }),
);

it.effect("says when a Download can't be saved, until one is", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { storage } = device;
    let isFull = true;
    device.storage = {
      ...storage,
      write: (changes) =>
        Effect.suspend(() =>
          isFull ? Effect.fail(new StorageFailure({ reason: "full" })) : storage.write(changes),
        ),
    };
    const app = yield* openApp(device);
    yield* app.add("one");
    expect(app.state("one")).toBeUndefined();
    expect(app.notices.state.getState().notice).toMatchObject({ type: "download-unsaved" });
    isFull = false;
    yield* app.add("one");
    yield* settle;
    expect(app.state("one")).toBe("downloaded");
    expect(app.notices.state.getState().notice).toBeUndefined();
  }),
);

it.effect("removes no file while what was saved can't be read", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* settle;
    yield* app.kill;
    const { storage } = device;
    const unavailable = Effect.fail(new StorageFailure({ reason: "unavailable" }));
    device.storage = {
      ...storage,
      read: (key) => (key.area === "downloads" ? unavailable : storage.read(key)),
    };
    const later = yield* openApp(device);
    yield* later.add("two");
    expect(later.notices.state.getState().notice).toMatchObject({ type: "download-unsaved" });
    expect(yield* device.files).toEqual(["track-one"]);
    yield* later.kill;
    device.storage = storage;
    expect((yield* openApp(device)).state("one")).toBe("downloaded");
  }),
);

it.effect("skips a Downloaded Track that the phone can't play, without asking the Source", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add("one");
    yield* app.add("two");
    yield* settle;
    device.sourceProblem = "unreachable";
    yield* app.core.commands.player.playTracks(tracks, 0);
    yield* app.fail("unsupported-media");
    yield* settle;
    expect(app.notices.state.getState().notice).toMatchObject({ type: "track-skipped" });
    expect(app.core.state.getState().player).toMatchObject({ index: 1, status: "playing" });
  }),
);

it.effect("plays a Downloaded Book of several files as one, without asking the server", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.downloads.addSpoken(tides);
    yield* app.downloads.addSpoken(waves);
    yield* settle;
    // That would count as listening, and could end what this device streams.
    expect(device.sessions).toBe(0);
    yield* app.core.commands.player.playBook("tides");
    yield* app.advance(50);
    yield* app.core.commands.player.pause;
    yield* settle;
    yield* app.kill;

    device.sourceProblem = "unreachable";
    device.asked = 0;
    const later = yield* openApp(device);
    const { player } = later.core.commands;
    const now = () => later.core.state.getState().player;
    yield* player.playBook("tides");
    expect(later.played).toEqual(["file://book-0-2-tides", "file://book-1-2-tides"]);
    expect(now()).toMatchObject({ status: "playing", positionSeconds: 50 });
    yield* player.next;
    expect(now().positionSeconds).toBe(80);
    yield* player.goToChapter(1);
    expect(now().positionSeconds).toBe(150);
    yield* player.previous;
    expect(now().positionSeconds).toBe(135);
    yield* player.setSpeed(1.5);
    yield* settle;
    expect(now()).toMatchObject({ status: "playing", speed: 1.5 });
    yield* player.playEpisode("waves");
    expect(later.played.at(-1)).toBe("file://episode-sea~waves");
    expect(now().status).toBe("playing");

    device.sourceProblem = "sign-in-required";
    device.connection.setState(rejected, true);
    yield* player.playBook("tides");
    expect(now()).toMatchObject({ status: "playing", positionSeconds: 135 });
    expect(device.asked).toBe(0);
  }),
);

it.effect("says how far a Book is, and streams it until all its files are there", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(
      () => Effect.andThen(Effect.ignore(device.moveHalfOfBook), Effect.never),
      (move) => move,
      noNetwork,
      noNetwork,
    );
    expect(app.downloads.progress(book)).toBeUndefined();
    yield* app.downloads.addSpoken(tides);
    yield* settle;
    expect(app.downloads.progress(book)).toMatchObject({
      finished: 0,
      percent: 25,
      state: "under-way",
    });
    yield* app.kill;

    const later = yield* openApp(device);
    expect(later.downloads.progress(book)).toMatchObject({
      finished: 1,
      percent: 50,
      state: "waiting",
    });
    yield* later.core.commands.player.playBook("tides");
    expect(later.played).toEqual(["https://books.test/session/tides"]);
  }),
);

it.effect("says that a Book waits only until something of it arrives", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(noNetwork, noNetwork);
    yield* app.downloads.addSpoken(tides);
    yield* settle;
    expect(app.downloads.progress(book)).toMatchObject({ percent: 0, state: "waiting" });
  }),
);

it.effect("goes on with the next file of a Book after it was killed between two", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(
      (move) => move,
      () => Effect.never,
    );
    yield* app.downloads.addSpoken(tides);
    yield* settle;
    yield* app.kill;
    expect(yield* device.files).toEqual(["book-0-2-tides"]);
    device.transfers.length = 0;
    const later = yield* openApp(device);
    yield* settle;
    expect(device.transfers).toEqual(["book-1-2-tides"]);
    expect(later.downloads.progress(book)).toMatchObject({ finished: 2, total: 2, percent: 100 });
  }),
);

it.effect("moves one file at a time, and counts those of both Sources together", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    let atOnce = 0;
    let most = 0;
    const slowly = (move: Transfer): Transfer =>
      Effect.sync(() => (most = Math.max(most, (atOnce += 1)))).pipe(
        Effect.andThen(Effect.sleep("1 second")),
        Effect.andThen(move),
        Effect.ensuring(Effect.sync(() => (atOnce -= 1))),
      );
    device.attempts.push(...Array.from({ length: 5 }, () => slowly));
    yield* app.downloads.add(album, ["one", "two"]);
    yield* app.downloads.addSpoken(tides);
    yield* app.downloads.addSpoken(waves);
    yield* TestClock.adjust("10 seconds");
    expect(most).toBe(1);
    expect(device.transfers).toHaveLength(5);
    expect(device.keptRunning.slice(-2)).toEqual(["4 of 5", "off"]);
  }),
);

it.effect("only streams a Book that the phone can't play as it is", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const converted = {
      ...tides,
      formats: [playable, { contentType: "audio/mp4", codec: "alac" }],
    };
    expect(app.downloads.canKeep(tides)).toBe(true);
    expect(app.downloads.canKeep(converted)).toBe(false);
    const { formats: _, ...unknown } = tides;
    expect(app.downloads.canKeep(unknown)).toBeUndefined();
    // The server can leave out the type of a file.
    expect(app.downloads.canKeep({ ...tides, formats: [playable, {}] })).toBeUndefined();

    // The server got other files before the library heard of it.
    device.book = { ...tides, formats: [{ contentType: "audio/mp4", codec: "alac" }] };
    yield* app.downloads.addSpoken(tides);
    yield* TestClock.adjust("1 hour");
    expect(yield* device.files).toEqual([]);
  }),
);

it.effect("streams a Book whose files on the server were replaced", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.downloads.addSpoken(tides);
    yield* settle;
    device.book = { ...tides, parts: [100, 100] };
    yield* app.core.commands.player.playBook("tides");
    expect(app.played).toEqual(["https://books.test/session/tides"]);
  }),
);

const one = { kind: "track", id: "one" } as const;

it.effect("says that a Download waits for its Source, also when that went away halfway", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(() =>
      Effect.andThen(
        Effect.ignore(device.moveHalf),
        Effect.suspend(() => {
          device.sourceProblem = "unreachable";
          return fails("connection")();
        }),
      ),
    );
    yield* app.add("one");
    yield* app.downloads.addSpoken(tides);
    yield* TestClock.adjust("1 hour");
    const waits = { state: "waiting", waitsFor: "source" };
    expect(app.downloads.progress(one)).toMatchObject(waits);
    expect(app.downloads.progress(book)).toMatchObject(waits);
    expect(app.downloads.unfinished()).toEqual([one, book]);
    device.sourceProblem = undefined;
    yield* TestClock.adjust("5 minutes");
    expect(app.state("one")).toBe("downloaded");
    expect(app.downloads.progress(book)).toMatchObject({ state: "downloaded" });
    expect(app.downloads.unfinished()).toEqual([]);
    expect(app.notices.state.getState().notice).toBeUndefined();
  }),
);

it.effect("says that it is retrying until data arrives again", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(
      // The phone gives up after a minute without data.
      () =>
        Effect.andThen(Effect.sleep("1 minute"), Effect.ignore(device.moveHalf)).pipe(
          Effect.andThen(fails("connection")()),
        ),
      () =>
        Effect.andThen(Effect.sleep("10 seconds"), Effect.andThen(device.moveHalf, Effect.never)),
    );
    yield* app.add("one");
    yield* TestClock.adjust("50 seconds");
    expect(app.state("one")).toBe("waiting");
    yield* TestClock.adjust("15 seconds");
    expect(app.state("one")).toBe("retrying");
    expect(app.downloads.progress(one)).toMatchObject({ state: "retrying" });
    yield* TestClock.adjust("10 seconds");
    expect(app.state("one")).toBe("under-way");
  }),
);

it.effect("shows a rejected sign-in as that, and goes on after signing in again", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    // Navidrome answers a rejected sign-in with a document, as it does for a broken file.
    device.attempts.push(
      ...Array.from(
        { length: 20 },
        () => () =>
          Effect.suspend(() => {
            device.sourceProblem = "sign-in-required";
            return noAudio();
          }),
      ),
    );
    yield* app.add("one");
    yield* settle;
    const signIn = { state: "waiting", waitsFor: "sign-in" };
    expect(app.downloads.progress(one)).toMatchObject(signIn);
    device.connection.setState(rejected, true);
    yield* TestClock.adjust("1 hour");
    expect(app.downloads.progress(one)).toMatchObject(signIn);

    device.sourceProblem = undefined;
    device.attempts.length = 0;
    device.connection.setState(signedIn, true);
    yield* settle;
    expect(app.state("one")).toBe("downloaded");
  }),
);

it.effect("gives one notice for an album whose Tracks are gone, and tries again from there", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const notice = () => app.notices.state.getState().notice;
    const gone = fails("missing");
    device.attempts.push(gone, (move) => move, gone);
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* TestClock.adjust("1 minute");
    expect(app.downloads.progress(album)).toMatchObject({ state: "failed", isGone: true });
    expect(notice()).toMatchObject({
      type: "download-failed",
      title: "The album album",
      isGone: true,
    });
    yield* app.notices.dismiss(notice()?.id ?? 0);
    expect(notice()).toBeUndefined();

    device.attempts.push(gone);
    yield* app.downloads.tryAgain(album);
    yield* TestClock.adjust("1 minute");
    // It failed anew, so it is told anew.
    expect(app.downloads.progress(album)).toMatchObject({ finished: 2, state: "failed" });
    yield* app.notices.act(notice()?.id ?? 0);
    yield* settle;
    expect(app.downloads.progress(album)).toMatchObject({ state: "downloaded" });
    expect(notice()).toBeUndefined();
  }),
);

it.effect("still knows after a restart what failed, and tells it until that is dismissed", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(fails("missing"));
    yield* app.add("one");
    yield* settle;
    expect(app.state("one")).toBe("failed");
    yield* app.kill;
    device.transfers.length = 0;
    // The listener may not have seen it before Android ended the app.
    const before = yield* openApp(device);
    const { notice } = before.notices.state.getState();
    expect(notice).toMatchObject({ type: "download-failed" });
    yield* before.notices.dismiss(notice?.id ?? 0);
    yield* before.kill;

    const later = yield* openApp(device);
    yield* settle;
    expect(later.downloads.progress(one)).toMatchObject({ state: "failed", isGone: true });
    expect(later.notices.state.getState().notice).toBeUndefined();
    expect(device.transfers).toEqual([]);

    yield* later.remove("one");
    yield* settle;
    expect(yield* device.storage.keys("downloads")).toHaveLength(1);
    // Nothing remembers the failure of a Download that is made anew.
    yield* later.add("one");
    yield* settle;
    expect(later.state("one")).toBe("downloaded");
  }),
);

it.effect("tries a failed file again when something else with it is Downloaded", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(fails("missing"));
    yield* app.add("one");
    yield* settle;
    yield* app.downloads.add(album, ["one", "two"]);
    yield* settle;
    expect(app.downloads.progress(album)).toMatchObject({ state: "downloaded" });
    expect(app.notices.state.getState().notice).toBeUndefined();
  }),
);

it.effect("takes the notice away with the Download", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(fails("missing"));
    yield* app.add("one");
    yield* settle;
    expect(app.notices.state.getState().notice).toBeDefined();
    yield* app.remove("one");
    expect(app.notices.state.getState().notice).toBeUndefined();
  }),
);

it.effect("gives one notice for a file that two Downloads need, until both are gone", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const notice = () => app.notices.state.getState().notice;
    device.attempts.push(
      (move) => Effect.andThen(Effect.sleep("1 second"), move),
      fails("missing"),
    );
    yield* app.add("two");
    yield* app.add("one");
    yield* app.downloads.add(album, ["one", "two"]);
    yield* TestClock.adjust("2 seconds");
    expect(notice()).toMatchObject({ title: "The track one" });
    yield* app.remove("one");
    expect(notice()).toMatchObject({ title: "The album album" });
    yield* app.notices.dismiss(notice()?.id ?? 0);
    expect(notice()).toBeUndefined();
    expect(app.downloads.progress(album)).toMatchObject({ state: "failed" });
  }),
);

it.effect("fails one item that its Source can't look up, and goes on with the others", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { resolveOriginals } = device.spoken;
    Object.assign(device.spoken, {
      resolveOriginals: (item: Parameters<typeof resolveOriginals>[0]) =>
        item.kind === "book"
          ? Effect.fail(new SourceFailure({ reason: "server-error" }))
          : resolveOriginals(item),
    });
    const app = yield* openApp(device);
    yield* app.downloads.addSpoken(tides);
    yield* app.downloads.addSpoken(waves);
    yield* TestClock.adjust("5 minutes");
    expect(app.downloads.progress(episode)).toMatchObject({ state: "downloaded" });
    expect(app.downloads.progress(book)).toMatchObject({ state: "failed" });
  }),
);

it.effect("says that an album is retrying while only some of its Tracks were tried", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(fails("connection"), () => Effect.never);
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* TestClock.adjust("5 seconds");
    expect(app.downloads.progress(album)).toMatchObject({ state: "retrying" });
  }),
);

it.effect("notes what failed for good by its ID only, and blames no file for its Source", () =>
  Effect.gen(function* () {
    const diagnostics = yield* makeDiagnostics;
    yield* Effect.gen(function* () {
      const { device, app } = yield* open;
      yield* diagnostics.open(yield* makePretendStorage, () => []);
      device.attempts.push(fails("missing"), () =>
        Effect.suspend(() => {
          device.sourceProblem = "unreachable";
          return fails("connection")();
        }),
      );
      yield* app.add("one");
      yield* settle;
      yield* app.add("two");
      yield* settle;
    }).pipe(diagnostics.record);
    const { entries } = diagnostics.state.getState();
    expect(entries.filter(({ operation }) => operation.startsWith("download"))).toMatchObject([
      {
        operation: "download.failed",
        error: "DownloadFailure",
        reason: "missing",
        source: "music",
        item: { kind: "track", id: "one" },
      },
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/The track|music\.test/u);
  }),
);

it.effect("says how many Downloads there are and how large they are", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(
      (move) => move,
      () => Effect.andThen(Effect.ignore(device.moveHalfOfBook), Effect.never),
    );
    yield* app.add("one");
    yield* settle;
    yield* app.downloads.addSpoken(tides);
    yield* settle;
    expect(yield* app.downloads.summary).toEqual({ count: 2, unfinished: 1, bytes: 150 });
  }),
);
