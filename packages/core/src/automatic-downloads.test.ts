import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startAutomaticDownloads } from "./automatic-downloads.ts";
import { startBooksAndShows } from "./books-and-shows-library.ts";
import { startCore } from "./core.ts";
import { makePretendCovers } from "./covers.ts";
import { DownloadFailure, type DownloaderService } from "./downloader.ts";
import { startDownloads } from "./downloads.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendDownloader } from "./pretend-downloader.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  type Episode,
  type Show,
} from "./sources.ts";
import { SpokenOnDevice } from "./spoken-places.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const HOUR = 3_600_000;
const owner = { address: "https://books.test", username: "ann" };
const playable = { contentType: "audio/mpeg", codec: "mp3" };
/** The switch is turned on two hours after the tests' clock began. */
const TURNED_ON = 2 * HOUR;
const episode = (id: string, publishedAt: number | undefined): Episode => ({
  id,
  title: `The ${id}`,
  showId: "sea",
  durationSeconds: 60,
  formats: [playable],
  ...(publishedAt !== undefined && { publishedAt }),
});
const old = episode("old", HOUR);
const waves = episode("waves", TURNED_ON + 1);
const tides = episode("tides", TURNED_ON + 2);
const settle = TestClock.adjust("1 second");

/** A phone and its server, which outlast the app. */
const makeDevice = Effect.gen(function* () {
  const server = yield* makePretendServerWith([]);
  const connectionTo = Effect.fnUntraced(function* () {
    const source = server.booksAndShows();
    yield* source.signIn(
      owner.address,
      { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
      () => Effect.void,
    );
    return source;
  });
  const { downloader } = yield* makePretendDownloader(100, Infinity);
  const device = {
    storage: (yield* makePretendStorage) as StorageService,
    downloader,
    /** What the server holds of the Show. */
    episodes: [old] as ReadonlyArray<Episode>,
    network: true,
    limitBytes: Infinity,
    transferFails: undefined as DownloadFailure["reason"] | undefined,
    permissionsAsked: 0,
    connectionTo,
    /** The listener finishes it on another device. */
    finishElsewhere: (id: string) =>
      Effect.flatMap(connectionTo(), (other) =>
        other.saveProgress(
          { kind: "episode", id, showId: "sea" },
          { positionSeconds: 60, durationSeconds: 60, finished: true, dismissed: false },
        ),
      ),
    files: Effect.map(Effect.orDie(downloader.files), (files) =>
      files.map(({ key }) => key.replace("episode-sea~", "")).sort(),
    ),
  };
  return device;
});
type Device = Effect.Success<typeof makeDevice>;

/** Starts the app, which ends as if it were killed. */
const openApp = Effect.fnUntraced(function* (device: Device) {
  const scope = yield* Scope.make();
  const app = yield* Effect.gen(function* () {
    const connection = createStore<SourceStatus>(() => ({
      source: owner,
      remembered: owner,
      storageUnavailable: false,
    }));
    const source: BooksAndShowsSourceService = {
      ...(yield* device.connectionTo()),
      readShows: () =>
        Stream.fromEffect(
          Effect.sync(() => {
            const show: Show = {
              id: "sea",
              title: "The Sea",
              episodes: device.episodes,
              episodeCount: device.episodes.length,
              updatedAt: 1,
            };
            return { shows: [show], unchanged: [], unreadable: [], share: 1 };
          }),
        ),
      resolveOriginals: ({ id }) =>
        Effect.succeed({
          files: [
            {
              url: Redacted.make(`https://books.test/${id}`),
              durationSeconds: 60,
              bytes: 100,
              ...playable,
            },
          ],
        }),
      resolveSpoken: ({ id }) =>
        Effect.succeed({
          files: [{ url: Redacted.make(`https://books.test/session/${id}`), durationSeconds: 60 }],
        }),
    };
    const downloader: DownloaderService = {
      ...device.downloader,
      hasAllowedNetwork: Effect.sync(() => device.network),
      spaceLeftBytes: Effect.sync(() => device.limitBytes),
      transfer: (key, file) =>
        Effect.suspend(() =>
          device.transferFails
            ? Effect.fail(new DownloadFailure({ reason: device.transferFails }))
            : device.downloader.transfer(key, file),
        ),
    };
    const notices = yield* makeNotices;
    const library = yield* startBooksAndShows(source, connection, {
      storage: device.storage,
      openCovers: () => makePretendCovers,
    });
    const downloads = yield* startDownloads(
      {
        storage: device.storage,
        music: {
          source: {
            resolveTrack: () => Effect.die("No music here."),
            checkReachability: Effect.void,
          },
          connection: createStore<SourceStatus>(() => ({
            source: undefined,
            storageUnavailable: false,
          })),
          storage: device.storage,
        },
        spoken: { source, connection, storage: device.storage },
      },
      downloader,
      [playable],
      createStore(() => ({ downloadsOverCellular: false, downloadsLimitGigabytes: 10 })),
      {
        tell: notices.show,
        clearNotice: notices.clear,
        askPermission: Effect.sync(() => void (device.permissionsAsked += 1)),
      },
    );
    const pretend = yield* makePretendPlayer;
    const core = yield* startCore.pipe(
      Effect.provideService(Player, pretend.player),
      Effect.provideService(BooksAndShowsSource, source),
      Effect.provideService(SpokenOnDevice, {
        connection,
        library,
        refreshProgress: library.refresh,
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
    // Waits until what was saved has been read.
    yield* downloads.find({ kind: "book", id: "" });
    const foundAtStart = downloads.automatic.episodeIds();
    /** What the core says, except that a test decides which Places can be recovered. */
    const listening = createStore(core.state.getState);
    core.state.subscribe((now) =>
      listening.setState({ ...now, recoverable: listening.getState().recoverable }),
    );
    yield* startAutomaticDownloads(downloads, library, listening);
    yield* settle;
    return {
      connection,
      library,
      downloads,
      listening,
      /** What was there by itself before anything else was looked at. */
      foundAtStart,
      player: core.commands.player,
      playing: () => core.state.getState().player,
      listen: Effect.fnUntraced(function* (seconds: number) {
        for (let second = 0; second < seconds; second += 1) {
          yield* TestClock.adjust("1 second");
          yield* pretend.advance(1);
        }
        yield* settle;
      }),
      notice: () => notices.state.getState().notice,
      /** What the phone holds or waits for, as the pages show it. */
      shown: () =>
        device.episodes.flatMap(({ id }) => {
          const progress = downloads.progress({ kind: "episode", id });
          return progress ? [`${id} ${progress.state}`] : [];
        }),
      switchTo: (on: boolean) => Effect.andThen(downloads.setAutomatic("sea", on), settle),
      add: (one: Episode) => Effect.andThen(downloads.addSpoken(one), settle),
      remove: (id: string) => Effect.andThen(downloads.remove({ kind: "episode", id }), settle),
      check: Effect.andThen(library.checkAll, settle),
    };
  }).pipe(Scope.provide(scope));
  return { ...app, kill: Scope.close(scope, Exit.void) };
});

type App = Effect.Success<ReturnType<typeof openApp>>;
const progressOf = ({ downloads }: App, id: string) => downloads.progress({ kind: "episode", id });

/** An app in which the switch was just turned on. */
const open = Effect.gen(function* () {
  const device = yield* makeDevice;
  yield* TestClock.adjust(TURNED_ON - 1000);
  const app = yield* openApp(device);
  yield* app.switchTo(true);
  return { device, app };
});
/** The server now holds these too, and the app has looked. */
const publish = Effect.fnUntraced(function* (
  device: Device,
  app: App,
  ...episodes: ReadonlyArray<Episode>
) {
  device.episodes = [...device.episodes, ...episodes];
  yield* app.check;
});

it.effect("is off at first, and then Downloads only what is published after it was turned on", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    yield* TestClock.adjust(TURNED_ON - 2000);
    const app = yield* openApp(device);
    expect(app.downloads.isAutomatic("sea")).toBe(false);
    yield* app.check;
    expect(app.shown()).toEqual([]);

    yield* app.switchTo(true);
    expect(app.downloads.isAutomatic("sea")).toBe(true);
    expect(app.shown()).toEqual([]);
    // The last two came out before, although the server has them only now.
    yield* publish(device, app, waves, episode("older", HOUR / 2), episode("undated", undefined));
    expect(app.shown()).toEqual(["waves downloaded"]);
    expect(yield* device.files).toEqual(["waves"]);

    yield* app.kill;
    const later = yield* openApp(device);
    expect(later.downloads.isAutomatic("sea")).toBe(true);
    yield* publish(device, later, tides);
    expect(later.shown()).toEqual(["waves downloaded", "tides downloaded"]);
  }),
);

it.effect("leaves out a date that is years away, and what the phone can't play", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    const unplayable = { ...tides, formats: [{ contentType: "audio/x-ms-wma" }] };
    yield* publish(device, app, episode("far", 1e13), unplayable);
    expect(app.shown()).toEqual([]);
  }),
);

it.effect("removes one that was finished on another device, and keeps the unfinished", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves, tides);
    yield* device.finishElsewhere("waves");
    yield* app.library.refresh;
    yield* settle;
    expect(app.shown()).toEqual(["tides downloaded"]);
    expect(yield* device.files).toEqual(["tides"]);
    // Nor does it come back once it counts as unfinished.
    yield* app.player.markFinished({ kind: "episode", id: "waves" }, false);
    yield* app.check;
    expect(app.shown()).toEqual(["tides downloaded"]);
  }),
);

it.effect("doesn't Download one that was finished before it got here", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* device.finishElsewhere("waves");
    yield* app.library.refresh;
    yield* settle;
    yield* publish(device, app, waves);
    expect(app.shown()).toEqual([]);
  }),
);

it.effect("removes one only after it stops playing", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves);
    yield* app.player.playEpisode("waves");
    yield* app.listen(20);
    yield* device.finishElsewhere("waves");
    yield* app.library.refresh;
    yield* settle;
    expect(app.playing().status).toBe("playing");
    expect(app.shown()).toEqual(["waves downloaded"]);
    yield* app.listen(45);
    expect(app.playing().status).toBe("ended");
    expect(app.shown()).toEqual([]);
    expect(yield* device.files).toEqual([]);
  }),
);

it.effect("keeps what the listener Downloaded, also if it was there by itself before", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* app.add(old);
    yield* publish(device, app, waves, tides);
    expect(progressOf(app, "waves")?.isAutomatic).toBe(true);
    yield* app.add(waves);
    expect(progressOf(app, "waves")?.isAutomatic).toBeUndefined();
    yield* app.kill;
    const later = yield* openApp(device);
    for (const { id } of [old, waves, tides]) yield* device.finishElsewhere(id);
    yield* later.library.refresh;
    yield* settle;
    expect(later.shown()).toEqual(["old downloaded", "waves downloaded"]);
  }),
);

it.effect("doesn't bring back what the listener removed, whoever Downloaded it", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves, tides);
    yield* app.add(tides);
    yield* app.remove("waves");
    yield* app.remove("tides");
    yield* app.check;
    expect(app.shown()).toEqual([]);
    yield* app.kill;
    const later = yield* openApp(device);
    yield* later.check;
    expect(later.shown()).toEqual([]);
    // It is still there to ask for.
    yield* later.add(waves);
    expect(later.shown()).toEqual(["waves downloaded"]);
  }),
);

it.effect("turned off, it Downloads nothing new, and still removes what is finished", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves);
    yield* app.switchTo(false);
    yield* publish(device, app, tides);
    expect(app.shown()).toEqual(["waves downloaded"]);
    // Turned on again, it starts from there.
    yield* app.switchTo(true);
    expect(app.shown()).toEqual(["waves downloaded"]);
    yield* app.switchTo(false);
    yield* app.kill;
    const later = yield* openApp(device);
    expect(later.downloads.isAutomatic("sea")).toBe(false);
    yield* device.finishElsewhere("waves");
    yield* later.library.refresh;
    yield* settle;
    expect(later.shown()).toEqual([]);
    expect(yield* device.files).toEqual([]);
  }),
);

it.effect("waits for the network and for room, and gives no notice", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    device.network = false;
    yield* publish(device, app, waves);
    const progress = () => progressOf(app, "waves");
    expect(progress()).toMatchObject({ state: "waiting", waitsFor: "wifi" });
    device.network = true;
    device.limitBytes = 50;
    yield* app.downloads.setForeground(true);
    yield* settle;
    expect(progress()).toMatchObject({ state: "waiting", waitsFor: "room" });
    expect(app.notice()).toBeUndefined();
    device.limitBytes = Infinity;
    yield* app.downloads.setForeground(true);
    yield* settle;
    expect(app.shown()).toEqual(["waves downloaded"]);
  }),
);

it.effect(
  "gives no notice when it fails or can't be saved, unless it is the listener's by then",
  () =>
    Effect.gen(function* () {
      const { device, app } = yield* open;
      device.transferFails = "missing";
      yield* publish(device, app, waves);
      expect(app.shown()).toEqual(["waves failed"]);
      expect(app.notice()).toBeUndefined();
      yield* app.add(waves);
      expect(app.notice()).toMatchObject({ type: "download-failed" });
      yield* app.kill;

      device.transferFails = undefined;
      const { storage } = device;
      device.storage = {
        ...storage,
        write: (changes) =>
          changes.some(({ area }) => area === "downloads")
            ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
            : storage.write(changes),
      };
      const full = yield* openApp(device);
      yield* publish(device, full, tides);
      expect(full.shown()).toEqual(["waves failed"]);
      expect(full.notice()).not.toMatchObject({ type: "download-unsaved" });
    }),
);

it.effect("asks for the permission with the switch, and not when something arrives", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    expect(device.permissionsAsked).toBe(1);
    yield* publish(device, app, waves);
    expect(device.permissionsAsked).toBe(1);
  }),
);

it.effect("tries again by itself what couldn't be saved", () =>
  Effect.gen(function* () {
    const device = yield* makeDevice;
    const { storage } = device;
    let isFull = false;
    device.storage = {
      ...storage,
      write: (changes) =>
        Effect.suspend(() =>
          isFull
            ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
            : storage.write(changes),
        ),
    };
    yield* TestClock.adjust(TURNED_ON - 1000);
    const app = yield* openApp(device);
    yield* app.switchTo(true);
    isFull = true;
    yield* publish(device, app, waves);
    expect(app.shown()).toEqual([]);
    isFull = false;
    yield* TestClock.adjust("2 minutes");
    expect(app.shown()).toEqual(["waves downloaded"]);
  }),
);

it.effect("keeps what is there as the listener's when its record is damaged", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves);
    yield* app.kill;
    for (const key of yield* device.storage.keys("downloads"))
      if (key.endsWith('"ann"]'))
        yield* device.storage.write([{ area: "downloads", key, value: "{" }]);
    yield* device.finishElsewhere("waves");
    const later = yield* openApp(device);
    yield* later.library.refresh;
    yield* settle;
    expect(later.shown()).toEqual(["waves downloaded"]);
    expect(later.downloads.isAutomatic("sea")).toBe(true);
  }),
);

it.effect("keeps one for as long as the phone offers its own Place in it", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves);
    app.listening.setState({
      recoverable: new Map([
        [
          "episode/waves",
          {
            device: { positionSeconds: 20, finished: false },
            server: { positionSeconds: 60, finished: true },
          },
        ],
      ]),
    });
    yield* device.finishElsewhere("waves");
    yield* app.library.refresh;
    yield* settle;
    expect(app.shown()).toEqual(["waves downloaded"]);
    app.listening.setState({ recoverable: new Map() });
    yield* settle;
    expect(app.shown()).toEqual([]);
  }),
);

it.effect("belongs to the account", () =>
  Effect.gen(function* () {
    const { device, app } = yield* open;
    yield* publish(device, app, waves);
    app.connection.setState({ source: { ...owner, username: "ben" } });
    yield* settle;
    yield* app.check;
    expect(app.downloads.isAutomatic("sea")).toBe(false);
    expect(app.shown()).toEqual([]);
  }),
);

it.effect("ends up right when the app is killed after any save", () =>
  Effect.gen(function* () {
    let kills = 0;
    for (let writes = 1; ; writes += 1) {
      yield* TestClock.adjust(TURNED_ON);
      const device = yield* makeDevice;
      const { storage, downloader } = device;
      const first = yield* openApp(device);
      yield* first.kill;
      // Nothing that a killed app still does reaches the device.
      let left = writes;
      const isDead = () => left <= 0;
      const alive = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E> =>
        Effect.suspend(() => (isDead() ? Effect.never : work));
      device.storage = {
        ...storage,
        write: (changes) =>
          alive(Effect.tap(storage.write(changes), () => Effect.sync(() => void (left -= 1)))),
      };
      device.downloader = {
        ...downloader,
        transfer: (key, file) => alive(downloader.transfer(key, file)),
        remove: (key) => alive(downloader.remove(key)),
      };
      const app = yield* openApp(device);
      const now = yield* Clock.currentTimeMillis;
      const [heard, dropped, kept] = ["heard", "dropped", "kept"].map((id) =>
        episode(id, now + 60_000),
      );
      if (!heard || !dropped || !kept) return yield* Effect.die("There are three.");
      let removed = false;
      let turnedOff = false;
      yield* Effect.forkDetach(
        Effect.gen(function* () {
          yield* app.downloads.setAutomatic("sea", true);
          device.episodes = [old, heard, dropped, kept];
          yield* app.library.checkAll;
          const areHere = () => [heard, dropped, kept].every(({ id }) => progressOf(app, id));
          while (!areHere()) yield* alive(Effect.sleep("1 second"));
          yield* app.downloads.addSpoken(kept);
          yield* app.downloads.remove({ kind: "episode", id: "dropped" });
          removed = true;
          yield* app.player.markFinished({ kind: "episode", id: "heard" }, true);
          yield* device.finishElsewhere("kept");
          yield* app.library.refresh;
          while (progressOf(app, "heard")) yield* alive(Effect.sleep("1 second"));
          yield* app.downloads.setAutomatic("sea", false);
          turnedOff = true;
        }),
      );
      yield* TestClock.adjust("10 seconds");
      const wasKilled = isDead();
      const hadDropped = removed || progressOf(app, "dropped") !== undefined;
      yield* Effect.forkDetach(app.kill);

      Object.assign(device, { storage, downloader });
      const later = yield* openApp(device);
      yield* later.check;
      yield* later.library.refresh;
      yield* settle;
      const isOn = later.downloads.isAutomatic("sea");
      const here = later.shown();
      // Whole, and exactly what the files are.
      expect(here.every((one) => one.endsWith(" downloaded"))).toBe(true);
      expect(yield* device.files).toEqual(here.map((one) => one.replace(" downloaded", "")).sort());
      // It was removed, as far as the phone knows.
      if (hadDropped && !later.foundAtStart.includes("dropped"))
        expect(here).not.toContain("dropped downloaded");
      if (removed) {
        if (turnedOff) expect(isOn).toBe(false);
        expect(here).toEqual(["kept downloaded"]);
      }
      yield* later.kill;
      if (!wasKilled) {
        expect(turnedOff).toBe(true);
        break;
      }
      kills += 1;
    }
    expect(kills).toBeGreaterThanOrEqual(5);
  }),
);
