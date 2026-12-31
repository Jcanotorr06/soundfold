import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import type { SourceStatus } from "./source-connection.ts";
import { MusicSource, type MusicSourceService, SourceFailure, type Track } from "./sources.ts";
import type { StorageService } from "./storage.ts";

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 100,
});
const [one, two, three, four, five] = [
  track("1"),
  track("2"),
  track("3"),
  track("4"),
  track("5"),
] as const;
const album = [one, two, three];
const otherAlbum = [four, five];

const makeServer = makePretendServerWith([...album, ...otherAlbum]);
type Server = Effect.Success<typeof makeServer>;

const signedIn = Effect.fnUntraced(function* (server: Server) {
  const source = server.music();
  yield* source.signIn(
    "fixture://music",
    { kind: "api-key", key: Redacted.make("fixture-key") },
    () => Effect.void,
  );
  return source;
});

/** Soundfold on one device. Every device is signed in to the same account. */
const openDevice = Effect.fnUntraced(function* (
  server: Server,
  initialName: string,
  {
    change = (source) => source,
    storage: kept,
  }: {
    readonly change?: (source: MusicSourceService) => MusicSourceService;
    /** That of an earlier run, to restart it. */
    readonly storage?: StorageService;
  } = {},
) {
  const source = yield* signedIn(server);
  const storage = kept ?? (yield* makePretendStorage);
  let name = initialName;
  const device = yield* makePretendPlayer;
  const connection = createStore<SourceStatus>(() => ({
    source: { address: "fixture://music", username: "fixture" },
    storageUnavailable: false,
  }));
  const settings = createStore<Pick<Settings, "replayGain">>(() => ({ replayGain: "automatic" }));
  const notices = yield* makeNotices;
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, change(source)),
    Effect.provideService(MusicOnDevice, {
      connection,
      covers: { shown: () => "device://cover", load: () => Effect.succeed("device://cover") },
      storage,
      settings,
      notices,
      deviceName: () => name,
    }),
  );
  yield* TestClock.adjust(0);
  return {
    ...device,
    ...core.commands.player,
    state: core.state.getState,
    connection,
    notices,
    storage,
    rename: (next: string) => {
      name = next;
    },
  };
});
type Device = Effect.Success<ReturnType<typeof openDevice>>;

const settle = TestClock.adjust(0);
/** Time passes for everyone. Those that play go on. */
const pass = (seconds: number, ...devices: ReadonlyArray<Device>) =>
  Effect.forEach(
    Array.from({ length: seconds }),
    () =>
      Effect.andThen(
        Effect.forEach(devices, ({ advance }) => advance(1)),
        TestClock.adjust("1 second"),
      ),
    { discard: true },
  );

/** What the server has, in short. */
const saved = (server: Server) => {
  const last = server.queueSaves().at(-1);
  return (
    last && {
      by: last.device,
      tracks: last.tracks.map(({ id }) => id).join(" "),
      index: last.index,
      positionSeconds: last.positionSeconds,
    }
  );
};
const savesBy = (server: Server, device: string) =>
  server.queueSaves().filter((save) => save.device === `Soundfold on ${device}`).length;

it.effect("a playing device saves the Queue when it starts, changes, pauses, and in between", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const by = "Soundfold on Pixel 9";
    yield* phone.playAlbum(album, 0);
    yield* settle;
    expect(saved(server)).toEqual({ by, tracks: "1 2 3", index: 0, positionSeconds: 0 });

    // Not with every step of the progress line, but about every 30 seconds.
    yield* pass(29, phone);
    expect(server.queueSaves()).toHaveLength(1);
    yield* pass(2, phone);
    expect(server.queueSaves()).toHaveLength(2);
    expect(saved(server)?.positionSeconds).toBeGreaterThanOrEqual(29);

    yield* phone.add([four], "last");
    yield* settle;
    expect(saved(server)).toMatchObject({ tracks: "1 2 3 4", index: 0 });
    yield* phone.skip(1);
    yield* settle;
    expect(saved(server)).toMatchObject({ index: 1, positionSeconds: 0 });

    yield* pass(7, phone);
    yield* phone.pause;
    yield* settle;
    expect(saved(server)).toMatchObject({ index: 1, positionSeconds: 7 });
    const { length } = server.queueSaves();
    yield* pass(120, phone);
    expect(server.queueSaves()).toHaveLength(length);
  }),
);

it.effect("a device says what it plays while it saves, and takes that back when it stops", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const player = yield* signedIn(server);
    const playing = Effect.map(player.readNowPlaying, (entries) =>
      entries.map(({ device, trackId }) => `${device}: ${trackId}`),
    );
    yield* phone.playAlbum(album, 0);
    yield* settle;
    expect(yield* playing).toEqual(["Soundfold on Pixel 9: 1"]);
    // The next Track begins by itself.
    yield* pass(102, phone);
    expect(yield* playing).toEqual(["Soundfold on Pixel 9: 2"]);
    yield* phone.pause;
    yield* settle;
    expect(yield* playing).toEqual([]);
  }),
);

it.effect(
  "of two devices that play, the one that started later saves until the other is used",
  () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const phone = yield* openDevice(server, "Pixel 9");
      const browser = yield* openDevice(server, "Firefox");
      yield* phone.playAlbum(album, 0);
      yield* pass(40, phone, browser);
      yield* browser.playAlbum(otherAlbum, 0);
      yield* settle;
      expect(saved(server)).toMatchObject({ by: "Soundfold on Firefox", tracks: "4 5" });

      // It notices within about 30 seconds, and from then on only the browser saves.
      yield* pass(31, phone, browser);
      const before = savesBy(server, "Pixel 9");
      const beforeInBrowser = savesBy(server, "Firefox");
      // Long enough for both to change Track.
      yield* pass(90, phone, browser);
      expect(savesBy(server, "Pixel 9")).toBe(before);
      expect(savesBy(server, "Firefox")).toBeGreaterThan(beforeInBrowser + 2);
      // Nobody stopped or changed what the phone plays.
      expect(phone.state()).toMatchObject({
        queue: album,
        player: { status: "playing", index: 1 },
      });

      yield* phone.seek(5);
      yield* settle;
      expect(saved(server)).toMatchObject({
        by: "Soundfold on Pixel 9",
        tracks: "1 2 3",
        index: 1,
      });
      yield* pass(31, phone, browser);
      const last = savesBy(server, "Firefox");
      yield* pass(45, phone, browser);
      expect(savesBy(server, "Firefox")).toBe(last);
      expect(browser.state().player.status).toBe("playing");
    }),
);

it.effect("a Queue that resumes where it was paused is saved again", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const browser = yield* openDevice(server, "Firefox");
    yield* phone.playAlbum(album, 0);
    yield* pass(10, phone);
    yield* phone.pause;
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(3, phone, browser);
    yield* browser.pause;
    yield* settle;
    expect(saved(server)?.by).toBe("Soundfold on Firefox");
    yield* phone.play;
    yield* settle;
    expect(saved(server)).toMatchObject({ by: "Soundfold on Pixel 9", positionSeconds: 10 });
  }),
);

it.effect("pausing the earlier device saves only if the later one has stopped by then", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const browser = yield* openDevice(server, "Firefox");
    yield* phone.playAlbum(album, 0);
    yield* pass(5, phone);
    yield* browser.playAlbum(otherAlbum, 0);
    // The phone may not know of the browser yet.
    yield* pass(5, phone, browser);
    yield* phone.pause;
    yield* settle;
    expect(saved(server)?.by).toBe("Soundfold on Firefox");

    yield* phone.play;
    yield* pass(5, phone, browser);
    yield* browser.seek(50);
    yield* pass(31, phone, browser);
    yield* browser.pause;
    yield* pass(5, phone, browser);
    expect(saved(server)?.by).toBe("Soundfold on Firefox");
    // The listener went on listening on the phone, so its Place is the latest.
    yield* phone.pause;
    yield* settle;
    expect(saved(server)?.by).toBe("Soundfold on Pixel 9");
  }),
);

it.effect("another Subsonic app counts as a device, also when it changes Track", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const app = yield* signedIn(server);
    yield* app.reportNowPlaying("4", "Another app", 0);
    yield* phone.playAlbum(album, 0);
    yield* pass(98, phone);
    yield* app.reportNowPlaying("5", "Another app", 0);
    const before = savesBy(server, "Pixel 9");
    yield* pass(62, phone);
    expect(savesBy(server, "Pixel 9")).toBeGreaterThan(before + 1);

    yield* app.reportStopped("5", "Another app");
    yield* pass(31, phone);
    yield* app.reportNowPlaying("4", "Another app", 0);
    yield* pass(31, phone);
    const last = savesBy(server, "Pixel 9");
    yield* pass(60, phone);
    expect(savesBy(server, "Pixel 9")).toBe(last);
  }),
);

it.effect("a device that gets another name while it plays goes on saving under that", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(album, 0);
    yield* pass(10, phone);
    phone.rename("Kitchen");
    yield* pass(61, phone);
    expect(saved(server)?.by).toBe("Soundfold on Kitchen");
  }),
);

it.effect("only the device that shuffled a Queue can un-shuffle it", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playShuffled([...album, ...otherAlbum]);
    yield* settle;
    const order = phone.state().queue?.map(({ id }) => id);
    expect(saved(server)?.tracks).toBe(order?.join(" "));
    yield* phone.toggleShuffle;
    yield* settle;
    expect(saved(server)).toMatchObject({ tracks: "1 2 3 4 5" });
  }),
);

const listOf = (tracks: ReadonlyArray<Track> | undefined) =>
  tracks?.map(({ id }) => id).join(" ") ?? "";
const recentOf = (device: Device) =>
  device.state().recentQueues.map(({ track: { id }, trackCount }) => `${id} of ${trackCount}`);

/** The phone's Queue is changed while it is paused, and 20 seconds after it was. */
const changeWhilePaused = Effect.fnUntraced(function* (phone: Device) {
  yield* phone.playAlbum(album, 0);
  yield* pass(20, phone);
  yield* phone.pause;
  yield* settle;
  yield* phone.add([five], "last");
  yield* pass(5, phone);
});

it.effect("a change to a Queue that isn't playing stays on the device until it plays", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* changeWhilePaused(phone);
    yield* phone.move(1, 2);
    yield* pass(60, phone);
    expect(saved(server)).toMatchObject({ tracks: "1 2 3", positionSeconds: 20 });
    yield* phone.play;
    yield* settle;
    expect(phone.state().player).toMatchObject({ status: "playing", positionSeconds: 20 });
    expect(saved(server)).toMatchObject({ tracks: "1 3 2 5", positionSeconds: 20 });
    expect(phone.state().recentQueues).toEqual([]);
  }),
);

for (const [when, isRestarted] of [
  ["", false],
  [", also after a restart", true],
] as const) {
  it.effect(`a changed Queue gives way if another device has played since${when}`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const browser = yield* openDevice(server, "Firefox");
      const before = yield* openDevice(server, "Pixel 9");
      yield* changeWhilePaused(before);
      yield* browser.playAlbum(otherAlbum, 1);
      yield* pass(10, browser);
      yield* browser.pause;
      yield* settle;
      const phone = isRestarted
        ? yield* openDevice(server, "Pixel 9", { storage: before.storage })
        : before;
      expect(listOf(phone.state().queue)).toBe("1 2 3 5");

      yield* phone.play;
      yield* settle;
      expect(listOf(phone.state().queue)).toBe("4 5");
      expect(phone.state().player).toMatchObject({
        status: "playing",
        index: 1,
        positionSeconds: 10,
      });
      expect(recentOf(phone)).toEqual(["1 of 4"]);
      expect(saved(server)).toMatchObject({ by: "Soundfold on Pixel 9", tracks: "4 5" });

      const { notice } = phone.notices.state.getState();
      expect(notice?.type).toBe("queue-replaced");
      yield* phone.notices.act(notice?.id ?? 0);
      yield* settle;
      expect(listOf(phone.state().queue)).toBe("1 2 3 5");
      expect(phone.state().player).toMatchObject({ status: "playing", positionSeconds: 20 });
      expect(saved(server)?.tracks).toBe("1 2 3 5");
    }),
  );
}

it.effect("a changed Queue plays if the server doesn't say within a second", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const browser = yield* openDevice(server, "Firefox");
    let isSlow = false;
    const phone = yield* openDevice(server, "Pixel 9", {
      change: (source) => ({
        ...source,
        readQueue: Effect.suspend(() => (isSlow ? Effect.never : source.readQueue)),
      }),
    });
    yield* changeWhilePaused(phone);
    yield* browser.playAlbum(otherAlbum, 0);
    isSlow = true;
    const playing = yield* Effect.forkChild(phone.play);
    yield* TestClock.adjust("999 millis");
    expect(phone.state().player.status).toBe("paused");
    yield* TestClock.adjust("1 millis");
    yield* Fiber.join(playing);
    expect(phone.state().player.status).toBe("playing");
    expect(listOf(phone.state().queue)).toBe("1 2 3 5");
  }),
);

it.effect("without an earlier answer, the time of the change decides", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const browser = yield* openDevice(server, "Firefox");
    let isOffline = true;
    const phone = yield* openDevice(server, "Pixel 9", {
      change: (source) => ({
        ...source,
        readQueue: Effect.suspend(() =>
          isOffline ? Effect.fail(new SourceFailure({ reason: "offline" })) : source.readQueue,
        ),
      }),
    });
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(1, browser);
    yield* browser.pause;
    yield* pass(1);
    // Nothing was played here, and it was made after the browser stopped.
    yield* phone.add([one, two], "last");
    yield* pass(1);
    isOffline = false;
    yield* phone.play;
    yield* settle;
    expect(listOf(phone.state().queue)).toBe("1 2");
  }),
);

it.effect("a Queue that reads as empty is read again before that is believed", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const browser = yield* openDevice(server, "Firefox");
    let emptyReads = 0;
    const phone = yield* openDevice(server, "Pixel 9", {
      change: (source) => ({
        ...source,
        readQueue: Effect.suspend(() => (emptyReads-- > 0 ? Effect.undefined : source.readQueue)),
      }),
    });
    yield* changeWhilePaused(phone);
    yield* browser.playAlbum(otherAlbum, 0);
    yield* settle;
    emptyReads = 1;
    const playing = yield* Effect.forkChild(phone.play);
    yield* TestClock.adjust("1 second");
    yield* Fiber.join(playing);
    expect(listOf(phone.state().queue)).toBe("4 5");
  }),
);

it.effect("a tapped Track of a changed Queue plays at once", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const browser = yield* openDevice(server, "Firefox");
    yield* changeWhilePaused(phone);
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(1, browser);
    yield* phone.playAt(3);
    yield* settle;
    expect(phone.state().player).toMatchObject({ status: "playing", index: 3 });
    expect(saved(server)).toMatchObject({ by: "Soundfold on Pixel 9", tracks: "1 2 3 5" });
  }),
);

it.effect("a device that stopped saving stays silent when the other one pauses", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    const browser = yield* openDevice(server, "Firefox");
    yield* phone.playAlbum(album, 0);
    yield* pass(5, phone, browser);
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(40, phone, browser);
    yield* browser.pause;
    // The phone goes on to its next Track, and nobody touches it.
    yield* pass(80, phone, browser);
    expect(phone.state().player).toMatchObject({ status: "playing", index: 1 });
    expect(saved(server)).toMatchObject({ by: "Soundfold on Firefox", positionSeconds: 40 });
  }),
);

interface Connection {
  /** How long a request takes, and as long again for its reply. */
  millis: number;
  fails?: boolean;
}
const sendOver =
  (connection: Connection) =>
  <A>(request: Effect.Effect<A, SourceFailure>) =>
    Effect.suspend(() =>
      Effect.sleep(connection.millis).pipe(
        Effect.andThen(
          connection.fails ? Effect.fail(new SourceFailure({ reason: "unreachable" })) : request,
        ),
        Effect.tap(Effect.sleep(connection.millis)),
      ),
    );
const slowly = (connection: Connection) => (source: MusicSourceService) => {
  const send = sendOver(connection);
  return {
    ...source,
    readQueue: send(source.readQueue),
    saveQueue: (...place: Parameters<typeof source.saveQueue>) => send(source.saveQueue(...place)),
    readNowPlaying: send(source.readNowPlaying),
    reportNowPlaying: (...playing: Parameters<typeof source.reportNowPlaying>) =>
      send(source.reportNowPlaying(...playing)),
    reportStopped: (...playing: Parameters<typeof source.reportStopped>) =>
      send(source.reportStopped(...playing)),
  };
};

it.effect("of two devices that start at the same moment, one saves", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const change = slowly({ millis: 100 });
    const phone = yield* openDevice(server, "Pixel 9", { change });
    const browser = yield* openDevice(server, "Firefox", { change });
    yield* phone.playAlbum(album, 0);
    yield* TestClock.adjust("50 millis");
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(40, phone, browser);
    const before = [savesBy(server, "Pixel 9"), savesBy(server, "Firefox")] as const;
    yield* pass(61, phone, browser);
    const saves = [savesBy(server, "Pixel 9") - before[0], savesBy(server, "Firefox") - before[1]];
    expect(saves.filter((count) => count > 0)).toHaveLength(1);
  }),
);

it.effect("a change while the pause is being saved stays on the device", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9", { change: slowly({ millis: 200 }) });
    yield* phone.playAlbum(album, 0);
    yield* pass(10, phone);
    yield* phone.pause;
    yield* TestClock.adjust("50 millis");
    yield* phone.add([five], "last");
    yield* pass(5, phone);
    expect(saved(server)).toMatchObject({ tracks: "1 2 3", positionSeconds: 10 });
  }),
);

it.effect("saving goes on after requests that failed, also for a pause", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const request = { millis: 1, fails: true };
    const phone = yield* openDevice(server, "Pixel 9", { change: slowly(request) });
    yield* phone.playAlbum(album, 0);
    yield* pass(2, phone);
    expect(server.queueSaves()).toEqual([]);
    request.fails = false;
    yield* pass(4, phone);
    expect(saved(server)).toMatchObject({ tracks: "1 2 3" });

    request.fails = true;
    yield* pass(60, phone);
    request.fails = false;
    yield* pass(31, phone);
    expect(saved(server)?.positionSeconds).toBeGreaterThan(60);

    request.fails = true;
    yield* phone.skip(1);
    yield* pass(3, phone);
    yield* phone.pause;
    yield* pass(1, phone);
    request.fails = false;
    yield* pass(6, phone);
    expect(saved(server)).toMatchObject({ index: 1, positionSeconds: 3 });
  }),
);

it.effect("a Track that is tapped during the check isn't replaced by the other Queue", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const browser = yield* openDevice(server, "Firefox");
    const request = { millis: 1 };
    const phone = yield* openDevice(server, "Pixel 9", { change: slowly(request) });
    yield* changeWhilePaused(phone);
    yield* browser.playAlbum(otherAlbum, 0);
    yield* pass(1, browser);
    request.millis = 300;
    yield* Effect.forkChild(phone.play);
    yield* TestClock.adjust("100 millis");
    yield* phone.playAt(2);
    yield* pass(3, phone);
    expect(listOf(phone.state().queue)).toBe("1 2 3 5");
    expect(phone.state().player).toMatchObject({ status: "playing", index: 2 });
  }),
);

it.effect("a changed Queue gives way if the app was killed before the server answered", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const browser = yield* openDevice(server, "Firefox");
    const request = { millis: 1 };
    const before = yield* openDevice(server, "Pixel 9", { change: slowly(request) });
    yield* before.playAlbum(album, 0);
    yield* pass(2, before);
    yield* before.pause;
    yield* pass(2);
    request.millis = 60_000;
    yield* before.add([five], "last");
    yield* pass(2);
    yield* browser.playAlbum(otherAlbum, 0);
    yield* settle;
    const phone = yield* openDevice(server, "Pixel 9", { storage: before.storage });
    expect(listOf(phone.state().queue)).toBe("1 2 3 5");
    yield* phone.play;
    yield* settle;
    expect(listOf(phone.state().queue)).toBe("4 5");
  }),
);

it.effect("one account's Queue never goes to another account", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9", { change: slowly({ millis: 200 }) });
    yield* phone.playAlbum(album, 0);
    yield* TestClock.adjust("50 millis");
    phone.connection.setState({
      source: { address: "fixture://music", username: "someone-else" },
    });
    yield* pass(5, phone);
    expect(server.queueSaves()).toEqual([]);
  }),
);
