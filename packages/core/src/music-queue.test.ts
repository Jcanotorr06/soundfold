import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { MusicOnDevice, type MusicOnDeviceService } from "./music-queue.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import { MusicSource, type Track } from "./sources.ts";
import { StorageFailure, type StorageService } from "./storage.ts";

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
  coverId: "cover",
  albumGainDb: -6,
  trackGainDb: -3,
});
const album = [track("1"), track("2"), track("3")];
const emile = { address: "https://music.example", username: "Émile" };

/** The app, from when it opens. Give it the storage of an earlier one to restart it. */
const openApp = Effect.fnUntraced(function* (
  storage: StorageService,
  account: SourceDetails | null = emile,
  covers: MusicOnDeviceService["covers"] = {
    shown: () => "device://cover",
    load: () => Effect.succeed("device://cover"),
  },
) {
  const source = (yield* makePretendServer).music();
  yield* source.signIn(
    "fixture://music",
    { kind: "api-key", key: Redacted.make("fixture-key") },
    () => Effect.void,
  );
  const connection = createStore<SourceStatus>(() => ({
    source: account ?? undefined,
    storageUnavailable: false,
  }));
  const device = yield* makePretendPlayer;
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, {
      ...source,
      resolveTrack: (id) =>
        Effect.succeed({
          files: [{ url: Redacted.make(`fixture://${id}`), durationSeconds: 60 }],
        }),
    }),
    Effect.provideService(MusicOnDevice, {
      connection,
      covers,
      storage,
    }),
  );
  return { ...device, core, connection, state: core.state.getState };
});

it.effect("tapping a Track queues its album from that Track", () =>
  Effect.gen(function* () {
    const { core, player, state, advance } = yield* openApp(yield* makePretendStorage);
    yield* core.commands.player.playAlbum(album, 1);
    expect(state().queue).toEqual(album);
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      item: { id: "2", title: "Track 2", secondLine: "Artist", gainDb: -6 },
    });
    yield* advance(61);
    expect(yield* player.snapshot).toMatchObject({ index: 2, positionSeconds: 1 });
  }),
);

/** Where the listener is after each save of the scenario below. */
const saves = [
  { why: "a tap on the second Track", index: 1, positionSeconds: 0 },
  { why: "five seconds of it", index: 1, positionSeconds: 5 },
  { why: "a seek while it plays", index: 1, positionSeconds: 40 },
  { why: "a short seek while it plays", index: 1, positionSeconds: 38 },
  { why: "a pause", index: 1, positionSeconds: 40 },
  { why: "a seek while paused", index: 1, positionSeconds: 57 },
  { why: "the next Track beginning by itself", index: 2, positionSeconds: 0 },
  { why: "going back a Track", index: 1, positionSeconds: 0 },
  { why: "the last Track beginning", index: 2, positionSeconds: 0 },
  { why: "the end of the Queue", index: 0, positionSeconds: 0 },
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

for (const [at, { why, ...place }] of saves.entries()) {
  it.effect(`the Queue, Track and position survive being killed after ${why}`, () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const { core, advance } = yield* openApp(killedAfter(at + 1, storage)).pipe(
        // Never closed, because closing an app is another thing than killing it.
        Scope.provide(Scope.makeUnsafe()),
      );
      const { playAlbum, seek, pause, play, skip } = core.commands.player;
      const settle = TestClock.adjust(0);
      yield* playAlbum(album, 1);
      yield* settle;
      for (const step of [
        advance(3),
        advance(2),
        seek(40),
        seek(38),
        advance(2),
        pause,
        seek(57),
        play,
      ])
        yield* Effect.andThen(step, settle);
      yield* Effect.andThen(advance(4), settle);
      yield* Effect.andThen(skip(-1), settle);
      yield* Effect.andThen(skip(1), settle);
      yield* Effect.andThen(advance(60), settle);

      const { state, player } = yield* openApp(storage);
      yield* settle;
      expect(state().queue).toEqual(album);
      expect(state().player).toMatchObject({
        status: "paused",
        item: { id: album[place.index]?.id },
        ...place,
      });
      expect((yield* player.snapshot).status).toBe("idle");
    }),
  );
}

it.effect("a save that failed is made up for by the next one", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    let isFull = true;
    const { core, advance } = yield* openApp({
      read: storage.read,
      write: (changes) =>
        Effect.suspend(() =>
          isFull ? Effect.fail(new StorageFailure({ reason: "full" })) : storage.write(changes),
        ),
    }).pipe(Scope.provide(Scope.makeUnsafe()));
    yield* core.commands.player.playAlbum(album, 1);
    yield* TestClock.adjust(0);
    isFull = false;
    yield* advance(1);
    yield* TestClock.adjust(0);

    const { state } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(state()).toMatchObject({ queue: album, player: { index: 1, positionSeconds: 1 } });
  }),
);

it.effect("Play without a Queue doesn't look like playing", () =>
  Effect.gen(function* () {
    const { core, state } = yield* openApp(yield* makePretendStorage);
    yield* core.commands.player.play;
    expect(state().player.status).toBe("idle");
  }),
);

it.effect("Play after a restart carries on from the Place", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const running = yield* Scope.make();
    const before = yield* Scope.provide(openApp(storage), running);
    yield* before.core.commands.player.playAlbum(album);
    yield* before.advance(32);
    // Closing it saves the exact Place, for another tab to carry on from.
    yield* Scope.close(running, Exit.void);

    const { player, press } = yield* openApp(storage);
    // A headset can start the app, so it presses before anything was read.
    yield* press({ type: "play" });
    yield* TestClock.adjust(0);
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "1" },
      positionSeconds: 32,
    });
  }),
);

it.effect("a Queue that was found again can be moved in before it plays", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const running = yield* Scope.make();
    const before = yield* Scope.provide(openApp(storage), running);
    yield* before.core.commands.player.playAlbum(album);
    yield* Scope.close(running, Exit.void);

    const { core, player, state } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    const { skip, seek, jump, play } = core.commands.player;
    yield* skip(-1);
    yield* skip(1);
    yield* seek(20);
    yield* jump(-5);
    expect(state().player).toMatchObject({ status: "paused", index: 1, positionSeconds: 15 });
    expect(yield* Effect.flip(seek(61))).toMatchObject({ reason: "invalid-position" });
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ index: 1, positionSeconds: 15 });
  }),
);

it.effect("the end of the Queue stops, and Play then starts it over", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, player, state, advance } = yield* openApp(storage);
    yield* core.commands.player.playAlbum(album, 2);
    yield* core.commands.player.skip(1);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", index: 2 });
    yield* advance(100);
    yield* TestClock.adjust(0);
    expect(state().player).toMatchObject({ status: "ended", index: 2, positionSeconds: 60 });

    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state().player).toMatchObject({
      status: "paused",
      index: 0,
      positionSeconds: 0,
    });

    yield* core.commands.player.play;
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 0,
      positionSeconds: 0,
    });
  }),
);

it.effect("another account doesn't get the Queue", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, connection, player, state } = yield* openApp(storage);
    yield* core.commands.player.playAlbum(album);
    connection.setState({ source: { ...emile, username: "Zoé" } });
    yield* TestClock.adjust(0);
    expect(state()).toMatchObject({ queue: undefined, player: { status: "idle" } });
    expect((yield* player.snapshot).status).toBe("paused");
    yield* core.commands.player.play;
    yield* core.commands.player.skip(1);
    expect((yield* player.snapshot).status).toBe("paused");
    connection.setState({ source: emile });
    yield* TestClock.adjust(0);
    expect(state()).toMatchObject({ queue: album, player: { status: "paused", index: 0 } });
  }),
);

it.effect("signing in brings the Queue back", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openApp(storage);
    yield* first.core.commands.player.playAlbum(album, 1);
    yield* TestClock.adjust(0);
    const { connection, state } = yield* openApp(storage, null);
    yield* TestClock.adjust(0);
    expect(state().queue).toBeUndefined();
    connection.setState({ source: emile });
    yield* TestClock.adjust(0);
    expect(state()).toMatchObject({ queue: album, player: { status: "paused", index: 1 } });
  }),
);

it.effect("a pause while the cover is awaited keeps the album silent", () =>
  Effect.gen(function* () {
    const { core, player, state } = yield* openApp(yield* makePretendStorage, emile, {
      shown: () => undefined,
      load: () => Effect.never,
    });
    yield* Effect.forkScoped(core.commands.player.playAlbum(album));
    yield* TestClock.adjust("100 millis");
    expect(state().player.status).toBe("playing");
    yield* core.commands.player.pause;
    yield* TestClock.adjust("10 seconds");
    expect(state().player.status).toBe("paused");
    expect((yield* player.snapshot).status).toBe("idle");
    // A cover that never comes doesn't keep the album from playing.
    yield* Effect.forkScoped(core.commands.player.play);
    yield* TestClock.adjust("1 second");
    expect((yield* player.snapshot).status).toBe("playing");
  }),
);
