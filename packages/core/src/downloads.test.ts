import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore, type StoreApi } from "zustand/vanilla";

import { startCore } from "./core.ts";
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
import { MusicSource, type MusicSourceService, SourceFailure, type Track } from "./sources.ts";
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
  readonly connection: StoreApi<SourceStatus>;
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
    connection: createStore<SourceStatus>(() => signedIn),
    sourceProblem: undefined,
    contentType: "audio/flac",
    attempts: [],
    asked: 0,
    transfers: [],
    keptRunning: [],
    permissionsAsked: 0,
    moveHalf: downloader.transfer("track-one", fixture.lostPartway),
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
      device.source,
      device.downloader,
      [],
      device.connection,
      {
        storage: device.storage,
        tell: notices.show,
        clearNotice: notices.clear,
        askPermission: Effect.sync(() => void (device.permissionsAsked += 1)),
      },
    );
    const pretend = yield* makePretendPlayer;
    const played: Array<string> = [];
    const core = yield* startCore.pipe(
      Effect.provideService(Player, {
        ...pretend.player,
        prepare: (plan) =>
          pretend.player.prepare({
            ...plan,
            resolve: (item) =>
              Effect.tap(plan.resolve(item), ({ files: [{ url }] }) =>
                Effect.sync(() => played.push(Redacted.value(url))),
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
    );
    // Also waits until what was saved has been read.
    yield* downloads.find("");
    yield* settle;
    return {
      downloads,
      core,
      played,
      fail: pretend.fail,
      notices,
      state: (id: string) => downloads.state.getState().tracks.get(id),
      add: (id: string) => downloads.add({ kind: "track", id }, [id]),
      remove: (id: string) => downloads.remove({ kind: "track", id }),
    };
  }).pipe(Scope.provide(scope));
  return { ...app, kill: Scope.close(scope, Exit.void) };
});

const noNetwork = () => Effect.fail(new DownloadFailure({ reason: "no-allowed-network" }));
/** As for a reply of "200 OK" with an error document. */
const noAudio = () => Effect.fail(new DownloadFailure({ reason: "unavailable" }));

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
    expect(app.downloads.state.getState().tracks.size).toBe(0);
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
    expect(app.downloads.progress(album)).toEqual({ finished: 1, total: 3 });
    yield* app.downloads.remove(album);
    yield* settle;
    expect(app.downloads.progress(album)).toBeUndefined();
    expect(yield* device.files).toEqual([]);
    expect(device.keptRunning.at(-1)).toBe("off");
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* settle;
    expect(app.downloads.progress(album)).toEqual({ finished: 3, total: 3 });
  }),
);

it.effect("goes on with the rest of an album when one Track fails", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.attempts.push(() => Effect.fail(new DownloadFailure({ reason: "missing" })));
    yield* app.downloads.add(album, ["one", "two", "three"]);
    yield* settle;
    expect(app.downloads.progress(album)).toEqual({ finished: 2, total: 3 });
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
    expect(app.downloads.progress(album)).toEqual({ finished: 4, total: 4 });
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
    expect(app.downloads.progress(playlist)).toEqual({ finished: 2000, total: 2000 });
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
            yield* settle;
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
      const states = later.downloads.state.getState().tracks;
      expect(Array.from(states.values()).every((state) => state === "downloaded")).toBe(true);
      expect(yield* device.files).toEqual(Array.from(states.keys(), (id) => `track-${id}`).sort());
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
    expect(yield* offline.downloads.find("one")).toBeUndefined();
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
    expect(yield* later.downloads.find("one")).toMatchObject({ contentType: "audio/mpeg" });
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
    expect([app.state("one"), app.state("two")]).toEqual(["waiting", "downloaded"]);
    expect(device.transfers.filter((key) => key === "track-one")).toHaveLength(5);
    // It no longer keeps the phone awake.
    expect(device.keptRunning.at(-1)).toBe("off");
    yield* app.downloads.setForeground(true);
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
    // After that it is an ordinary record again.
    yield* later.remove("one");
    yield* later.kill;
    expect((yield* openApp(device)).downloads.state.getState().tracks.size).toBe(0);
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
