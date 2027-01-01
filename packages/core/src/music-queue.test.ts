import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { isLastTrack, type ListeningState } from "./listening.ts";
import type { RemovedTracks } from "./music-library.ts";
import { MusicOnDevice, type MusicOnDeviceService } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { type PlaybackItem, Player, type PlayerService } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import { MusicSource, type Track } from "./sources.ts";
import { noStorage, StorageFailure, type StorageService } from "./storage.ts";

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
  const removed = yield* Queue.unbounded<RemovedTracks>();
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const settings = createStore<Pick<Settings, "replayGain">>(() => ({ replayGain: "automatic" }));
  /** What the player last got to play. */
  let items: ReadonlyArray<PlaybackItem> = [];
  const player: PlayerService = {
    ...device.player,
    prepare: (plan) =>
      Effect.suspend(() => {
        ({ items } = plan);
        return device.player.prepare(plan);
      }),
    changeList: (list, index) =>
      Effect.suspend(() => {
        items = list;
        return device.player.changeList(list, index);
      }),
  };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, player),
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
      settings,
      notices,
      deviceName: () => "Pixel 9",
      removedTracks: Stream.fromQueue(removed),
    }),
  );
  // It asks the server for the Queue twice, because that has none yet.
  yield* TestClock.adjust("250 millis");
  return {
    ...device,
    core,
    connection,
    settings,
    items: () => items,
    notices,
    notice: () => notices.state.getState().notice,
    state: core.state.getState,
    /** The server no longer has them. */
    remove: (...trackIds: ReadonlyArray<string>) =>
      Effect.andThen(
        Queue.offer(removed, { owner: account ?? emile, trackIds: new Set(trackIds) }),
        TestClock.adjust(0),
      ),
  };
});

/** It asks the server for a newer Queue first, which has none. */
const playAfterRestart = Effect.fnUntraced(function* ({
  commands,
}: Effect.Success<ReturnType<typeof openApp>>["core"]) {
  const playing = yield* Effect.forkChild(commands.player.play, { startImmediately: true });
  yield* TestClock.adjust("250 millis");
  yield* Fiber.join(playing);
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
  { why: "the server having that pause", index: 1, positionSeconds: 40 },
  { why: "a seek while paused", index: 1, positionSeconds: 57 },
  { why: "the next Track beginning by itself", index: 2, positionSeconds: 0 },
  { why: "going back a Track", index: 1, positionSeconds: 0 },
  { why: "the last Track beginning", index: 2, positionSeconds: 0 },
  { why: "the end of the Queue", status: "ended", index: 0, positionSeconds: 0 },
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
      keys: storage.keys,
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
    yield* TestClock.adjust("250 millis");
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
      status: "ended",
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
    yield* playAfterRestart(core);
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

const ids = ({ queue }: { readonly queue: ReadonlyArray<Track> | undefined }) =>
  queue?.map(({ id }) => id).join(" ");
const others = [track("a"), track("b")];

it.effect("Play next and Add to Queue change what follows, and the current Track goes on", () =>
  Effect.gen(function* () {
    const { core, player, state, advance } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, add } = core.commands.player;
    yield* playAlbum(album, 1);
    yield* advance(20);
    yield* add(others, "next");
    yield* add([track("z")], "last");
    expect(ids(state())).toBe("1 2 a b 3 z");
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      item: { id: "2" },
      positionSeconds: 20,
    });
    yield* advance(41);
    expect((yield* player.snapshot).item?.id).toBe("a");
  }),
);

it.effect("adding without a Queue makes one, paused at its first Track", () =>
  Effect.gen(function* () {
    const { core, player, state } = yield* openApp(yield* makePretendStorage);
    yield* core.commands.player.add(others, "next");
    expect(ids(state())).toBe("a b");
    expect(state().player).toMatchObject({ status: "paused", index: 0, positionSeconds: 0 });
    expect((yield* player.snapshot).status).toBe("idle");
    const playing = yield* Effect.forkChild(core.commands.player.play);
    // It asks again whether another device has a Queue.
    yield* TestClock.adjust("1 second");
    yield* Fiber.join(playing);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", item: { id: "a" } });
  }),
);

it.effect("moving Tracks around the current one leaves it playing", () =>
  Effect.gen(function* () {
    const { core, player, state, advance } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, move } = core.commands.player;
    yield* playAlbum([...album, ...others], 1);
    yield* advance(20);
    yield* move(0, 3);
    expect(ids(state())).toBe("2 3 a 1 b");
    expect(yield* move(3, "next")).toBe(1);
    expect(ids(state())).toBe("2 1 3 a b");
    yield* move(0, 2);
    expect(ids(state())).toBe("1 3 2 a b");
    expect(yield* move(0, "next")).toBe(2);
    expect(ids(state())).toBe("3 2 1 a b");
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      item: { id: "2" },
      positionSeconds: 20,
    });
    yield* advance(41);
    expect((yield* player.snapshot).item?.id).toBe("1");
  }),
);

it.effect("removing the current Track goes on with the one after it", () =>
  Effect.gen(function* () {
    const { core, player, state, advance } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, remove } = core.commands.player;
    yield* playAlbum([...album, ...others], 2);
    yield* advance(20);
    yield* remove(0);
    expect(yield* player.snapshot).toMatchObject({
      index: 1,
      item: { id: "3" },
      positionSeconds: 20,
    });
    yield* remove(1);
    expect(ids(state())).toBe("2 a b");
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      item: { id: "a" },
      positionSeconds: 0,
    });
    expect(state().player).toMatchObject({ index: 1, item: { id: "a" } });
  }),
);

it.effect("removing the last Track while it plays stops, and Play starts the rest over", () =>
  Effect.gen(function* () {
    const { core, player, state } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, remove, play } = core.commands.player;
    yield* playAlbum(album, 2);
    yield* remove(2);
    yield* TestClock.adjust(0);
    expect(state().player).toMatchObject({ status: "paused", index: 0, positionSeconds: 0 });
    expect((yield* player.snapshot).status).toBe("paused");
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ status: "playing", item: { id: "1" } });
  }),
);

it.effect("removing the only Track leaves no Queue, also after a restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, player, state } = yield* openApp(storage);
    yield* core.commands.player.playAlbum(others.slice(0, 1));
    yield* core.commands.player.remove(0);
    yield* TestClock.adjust(0);
    expect(state()).toMatchObject({ queue: undefined, player: { status: "idle" } });
    expect((yield* player.snapshot).status).toBe("paused");

    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state().queue).toBeUndefined();
  }),
);

it.effect("choosing a Track in the Queue plays it, also while paused", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openApp(storage);
    yield* first.core.commands.player.playAlbum(album);
    yield* first.core.commands.player.pause;
    yield* first.core.commands.player.playAt(2);
    expect(yield* first.player.snapshot).toMatchObject({ status: "playing", item: { id: "3" } });
    yield* TestClock.adjust(0);

    const { core, player } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    yield* core.commands.player.playAt(1);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", item: { id: "2" } });
  }),
);

it.effect("what is added to a Queue that has ended is what Play goes on with", () =>
  Effect.gen(function* () {
    const { core, player, state, advance } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, add, play } = core.commands.player;
    yield* playAlbum(album, 2);
    yield* advance(60);
    yield* TestClock.adjust(0);
    yield* add(others, "last");
    expect(ids(state())).toBe("1 2 3 a b");
    expect(state().player).toMatchObject({ status: "paused", index: 3, positionSeconds: 0 });
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ status: "playing", item: { id: "a" } });
  }),
);

const longAlbum = Array.from({ length: 12 }, (_, at) => track(String(at + 1)));

it.effect("shuffling goes on with the current Track, and un-shuffling finds the order again", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, player, state, advance } = yield* openApp(storage);
    const { playAlbum, toggleShuffle, add, move, remove } = core.commands.player;
    yield* playAlbum(longAlbum, 4);
    expect(state().shuffled).toBe(false);
    yield* advance(20);
    yield* toggleShuffle;
    expect(state().shuffled).toBe(true);
    expect(state().queue).not.toEqual(longAlbum);
    expect(new Set(state().queue)).toEqual(new Set(longAlbum));
    const current = { status: "playing", item: { id: "5" }, positionSeconds: 20 };
    expect(yield* player.snapshot).toMatchObject({ ...current, index: 0 });

    yield* add(others, "next");
    yield* add([track("z")], "last");
    expect(ids(state())).toMatch(/^5 a b .* z$/u);
    yield* move(2, 8);
    yield* remove(state().queue?.findIndex(({ id }) => id === "2") ?? -1);
    yield* TestClock.adjust(0);

    // The order is still there after a restart.
    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state()).toMatchObject({ shuffled: true, queue: state().queue });
    yield* restarted.core.commands.player.toggleShuffle;
    expect(ids(restarted.state())).toBe("1 3 4 5 a b 6 7 8 9 10 11 12 z");

    yield* toggleShuffle;
    expect(ids(state())).toBe("1 3 4 5 a b 6 7 8 9 10 11 12 z");
    expect(yield* player.snapshot).toMatchObject({ ...current, index: 3 });
    expect(state().shuffled).toBe(false);
  }),
);

it.effect("an album can be played shuffled, and the next Queue starts with both off", () =>
  Effect.gen(function* () {
    const { core, player, state } = yield* openApp(yield* makePretendStorage);
    const { playShuffled, playAlbum, toggleShuffle, stepRepeat } = core.commands.player;
    yield* playShuffled(longAlbum);
    expect(state()).toMatchObject({ shuffled: true, repeat: "off" });
    expect(state().queue).not.toEqual(longAlbum);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", index: 0 });
    yield* toggleShuffle;
    expect(state().queue).toEqual(longAlbum);

    yield* toggleShuffle;
    yield* stepRepeat;
    yield* playAlbum(album);
    expect(state()).toMatchObject({ queue: album, shuffled: false, repeat: "off" });
  }),
);

it.effect("a repeated Queue goes on from the start, by itself and with Next", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, player, state, advance } = yield* openApp(storage);
    const { playAlbum, stepRepeat, skip } = core.commands.player;
    yield* playAlbum(album, 2);
    expect(isLastTrack(state())).toBe(true);
    yield* stepRepeat;
    expect(isLastTrack(state())).toBe(false);
    yield* advance(61);
    expect(yield* player.snapshot).toMatchObject({ index: 0, positionSeconds: 1 });
    yield* skip(1);
    yield* skip(1);
    yield* skip(1);
    expect((yield* player.snapshot).index).toBe(0);
    yield* TestClock.adjust(0);

    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state().repeat).toBe("queue");
    yield* restarted.core.commands.player.playAt(2);
    yield* restarted.advance(61);
    expect((yield* restarted.player.snapshot).index).toBe(0);
  }),
);

it.effect("a repeated Track starts over until Next", () =>
  Effect.gen(function* () {
    const { core, player, advance } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, stepRepeat, skip } = core.commands.player;
    yield* playAlbum(album);
    yield* stepRepeat;
    yield* stepRepeat;
    yield* advance(130);
    expect(yield* player.snapshot).toMatchObject({ index: 0, positionSeconds: 10 });
    yield* skip(1);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", index: 1 });
  }),
);

it.effect("the notification's buttons shuffle, and step through the ways to repeat", () =>
  Effect.gen(function* () {
    const { core, press, state } = yield* openApp(yield* makePretendStorage);
    yield* core.commands.player.playAlbum(longAlbum);
    yield* press({ type: "shuffle" });
    yield* TestClock.adjust(0);
    expect(state().shuffled).toBe(true);
    const seen: Array<string> = [];
    for (const _ of [1, 2, 3]) {
      yield* press({ type: "repeat" });
      yield* TestClock.adjust(0);
      seen.push(state().repeat);
    }
    expect(seen).toEqual(["queue", "track", "off"]);
  }),
);

const longList = Array.from({ length: 5200 }, (_, at) => track(String(at)));

it.effect(
  "a Queue holds 5,000 Tracks: from the chosen one, picked at random, or what still fits",
  () =>
    Effect.gen(function* () {
      const { core, state, notice } = yield* openApp(yield* makePretendStorage);
      const { playAlbum, playShuffled, add, remove, toggleShuffle } = core.commands.player;
      yield* playAlbum(longList, 100);
      expect(state().queue).toEqual(longList.slice(100, 5100));
      expect(state().player).toMatchObject({ index: 0, item: { id: "100" } });

      yield* playShuffled(longList);
      expect(new Set(state().queue).size).toBe(5000);
      expect(state().queue?.some(({ id }) => Number(id) >= 5000)).toBe(true);
      yield* toggleShuffle;
      const numbers = state().queue?.map(({ id }) => Number(id)) ?? [];
      expect(numbers.every((number, at) => at === 0 || number > (numbers[at - 1] ?? 0))).toBe(true);
      // Only the Undo of what was replaced.
      yield* TestClock.adjust("10 seconds");
      expect(notice()).toBeUndefined();

      yield* remove(4999);
      yield* remove(4998);
      yield* add([track("a"), track("b"), track("c")], "next");
      expect(state().queue).toHaveLength(5000);
      expect(state().queue?.filter(({ id }) => /[abc]/u.test(id))).toEqual(others);
      expect(notice()).toMatchObject({ type: "queue-full", leftOut: 1 });
      yield* add(others, "last");
      expect(notice()).toMatchObject({ type: "queue-full", leftOut: 2 });
      expect(state().queue).toHaveLength(5000);
    }),
);

const gains = ({ queue }: ListeningState, items: ReadonlyArray<PlaybackItem>) =>
  queue?.map((_, at) => items[at]?.gainDb);

it.effect("the album's gain is used where the Queue plays an album in order", () =>
  Effect.gen(function* () {
    const { core, state, settings, items } = yield* openApp(yield* makePretendStorage);
    const { playAlbum, add, move, skip, toggleShuffle } = core.commands.player;
    const numbered = Array.from({ length: 4 }, (_, at) => ({
      ...track(String(at + 1)),
      trackNumber: at + 1,
    }));
    const single = { ...track("s"), albumId: "another" };
    const playAgain = Effect.andThen(TestClock.adjust("1 second"), playAlbum(numbered));
    yield* playAlbum(numbered);
    expect(gains(state(), items())).toEqual([-6, -6, -6, -6]);
    // One from another album comes in between, and the album goes on.
    yield* add([single], "next");
    yield* move(0, 1);
    expect(gains(state(), items())).toEqual([-3, -6, -6, -6, -6]);
    yield* move(4, 2);
    // What is heard already keeps its gain.
    expect(ids(state())).toBe("s 1 4 2 3");
    expect(gains(state(), items())).toEqual([-3, -6, -6, -6, -6]);

    // A Track that comes once more doesn't change how the album sounds.
    yield* playAgain;
    yield* add(numbered.slice(1, 2), "last");
    yield* add(numbered.slice(1, 2), "last");
    expect(gains(state(), items())).toEqual([-6, -6, -6, -6, -3, -3]);

    yield* playAgain;
    yield* toggleShuffle;
    expect(gains(state(), items())).toEqual([-6, -3, -3, -3]);
    yield* toggleShuffle;
    expect(gains(state(), items())).toEqual([-6, -6, -6, -6]);

    settings.setState({ replayGain: "track" });
    yield* TestClock.adjust(0);
    expect(gains(state(), items())).toEqual([-6, -3, -3, -3]);
    settings.setState({ replayGain: "off" });
    yield* TestClock.adjust(0);
    expect(gains(state(), items())).toEqual([-6, 0, 0, 0]);
    // The one that was heard changes once the next one is.
    yield* skip(1);
    yield* TestClock.adjust(0);
    expect(gains(state(), items())).toEqual([0, 0, 0, 0]);
    yield* playAlbum([single, ...numbered]);
    settings.setState({ replayGain: "album" });
    yield* TestClock.adjust(0);
    yield* playAlbum([single, ...numbered]);
    expect(gains(state(), items())).toEqual([-6, -6, -6, -6, -6]);
  }),
);

const recentIds = ({ recentQueues }: ListeningState) =>
  recentQueues.map(({ track: { id }, place }) => `${id}@${place.positionSeconds}`).join(" ");
const accept = Effect.fnUntraced(function* ({
  notices,
}: Effect.Success<ReturnType<typeof openApp>>) {
  const { notice } = notices.state.getState();
  if (notice) yield* notices.act(notice.id);
});

it.effect("Undo puts back the Queue, Track, position, shuffle and repeat, and plays on", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { core, player, state, notice, advance } = app;
    const { playAlbum, playShuffled, stepRepeat, skip, toggleShuffle } = core.commands.player;
    yield* playAlbum(album);
    expect(notice()).toBeUndefined();
    yield* playShuffled(longAlbum);
    yield* stepRepeat;
    yield* skip(1);
    yield* advance(23);
    const before = state();

    yield* playAlbum(others);
    expect(state()).toMatchObject({ queue: others, shuffled: false, repeat: "off" });
    expect(notice()).toMatchObject({ type: "queue-replaced" });
    yield* accept(app);
    expect(notice()).toBeUndefined();
    expect(state()).toMatchObject({ queue: before.queue, shuffled: true, repeat: "queue" });
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      item: { id: before.queue?.[1]?.id },
      positionSeconds: 23,
    });
    // What Undo took away can still be brought back.
    expect(recentIds(state())).toBe("a@0 1@0");
    yield* toggleShuffle;
    expect(state().queue).toEqual(longAlbum);
  }),
);

it.effect("Undo leaves a Queue paused that was paused, and is there for 10 seconds", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { core, player, state, notice } = app;
    const { playAlbum, pause, seek, play } = core.commands.player;
    yield* playAlbum(album, 1);
    yield* seek(30);
    yield* pause;
    yield* playAlbum(others);
    yield* TestClock.adjust("9 seconds");
    yield* accept(app);
    expect(state()).toMatchObject({
      queue: album,
      player: { status: "paused", index: 1, positionSeconds: 30 },
    });
    // The lock screen shows what the player has.
    const paused = { status: "paused", item: { id: "2" }, positionSeconds: 30 };
    expect(yield* player.snapshot).toMatchObject(paused);
    yield* play;
    expect(yield* player.snapshot).toMatchObject({ ...paused, status: "playing" });

    yield* playAlbum(others);
    yield* TestClock.adjust("10 seconds");
    expect(notice()).toBeUndefined();
  }),
);

it.effect("Play right after an Undo plays, also without a cover yet", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage, emile, {
      shown: () => undefined,
      load: () => Effect.never,
    });
    const { core, player } = app;
    const { add, playAlbum, play } = core.commands.player;
    yield* add(album, "last");
    yield* Effect.forkScoped(playAlbum(others));
    yield* TestClock.adjust("1 second");
    yield* Effect.forkScoped(accept(app));
    yield* Effect.forkScoped(play);
    yield* TestClock.adjust("1 second");
    expect(yield* player.snapshot).toMatchObject({ status: "playing", item: { id: "1" } });
  }),
);

it.effect("a Recent Queue resumes at its Place, and the current one takes its turn there", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const running = yield* Scope.make();
    const first = yield* Scope.provide(openApp(storage), running);
    const { playAlbum, stepRepeat } = first.core.commands.player;
    yield* playAlbum(album, 1);
    yield* stepRepeat;
    yield* first.advance(12);
    yield* playAlbum(longAlbum, 6);
    yield* first.advance(7);
    yield* playAlbum(others);
    yield* first.advance(4);
    yield* Scope.close(running, Exit.void);

    const { core, player, state, notice } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(recentIds(state())).toBe("7@7 2@12");
    expect(state().recentQueues[1]).toMatchObject({ trackCount: 3, place: { index: 1 } });
    yield* core.commands.player.resumeQueue(state().recentQueues[1]?.id ?? "");
    expect(state()).toMatchObject({ queue: album, repeat: "queue", shuffled: false });
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      item: { id: "2" },
      positionSeconds: 12,
    });
    expect(recentIds(state())).toBe("a@4 7@7");
    expect(notice()).toMatchObject({ type: "queue-replaced" });
  }),
);

it.effect("a Recent Queue says when it was last heard, not when it was replaced", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const running = yield* Scope.make();
    const first = yield* Scope.provide(openApp(storage), running);
    yield* first.core.commands.player.playAlbum(album);
    yield* TestClock.adjust("1 minute");
    yield* first.advance(5);
    yield* TestClock.adjust(0);
    yield* first.core.commands.player.pause;
    yield* Scope.close(running, Exit.void);
    yield* TestClock.adjust("1 day");

    const { core, state } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    yield* core.commands.player.playAlbum(others);
    expect(state().recentQueues).toMatchObject([{ leftAt: 60_250 }]);
    yield* core.commands.player.playAlbum(longAlbum);
    yield* TestClock.adjust(0);
    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state().recentQueues[1]).toMatchObject({ leftAt: 60_250 });
  }),
);

it.effect("the device keeps the last 10 replaced Queues, and no others in its storage", () =>
  Effect.gen(function* () {
    const pretend = yield* makePretendStorage;
    const stored = new Set<string>();
    const storage: StorageService = {
      read: pretend.read,
      keys: pretend.keys,
      write: (changes) => {
        for (const { key, value } of changes)
          if (value === undefined) stored.delete(key);
          else stored.add(key);
        return pretend.write(changes);
      },
    };
    const { core, state } = yield* openApp(storage);
    const { playAlbum, resumeQueue } = core.commands.player;
    const keptQueues = () => [...stored].filter((key) => key.startsWith("music/recent-queue/"));
    for (const one of longAlbum) {
      yield* playAlbum([one]);
      yield* TestClock.adjust(0);
    }
    expect(recentIds(state())).toBe("11@0 10@0 9@0 8@0 7@0 6@0 5@0 4@0 3@0 2@0");
    expect(keptQueues()).toHaveLength(10);
    // Bringing one back makes room for the current one.
    yield* resumeQueue(state().recentQueues[4]?.id ?? "");
    yield* TestClock.adjust(0);
    expect(recentIds(state())).toBe("12@0 11@0 10@0 9@0 8@0 6@0 5@0 4@0 3@0 2@0");
    expect(keptQueues()).toHaveLength(10);

    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(recentIds(restarted.state())).toBe(recentIds(state()));
    yield* restarted.core.commands.player.resumeQueue(state().recentQueues[9]?.id ?? "");
    expect(ids(restarted.state())).toBe("2");
  }),
);

it.effect("a Queue that is replaced is never lost, whenever the app is killed", () =>
  Effect.gen(function* () {
    for (const count of [1, 2, 3, 4, 5, 6]) {
      const storage = yield* makePretendStorage;
      const { core, state, advance } = yield* openApp(killedAfter(count, storage)).pipe(
        Scope.provide(Scope.makeUnsafe()),
      );
      const { playAlbum, resumeQueue } = core.commands.player;
      const settle = TestClock.adjust(0);
      yield* Effect.andThen(playAlbum(album, 1), settle);
      yield* Effect.andThen(advance(8), settle);
      yield* Effect.andThen(playAlbum(others), settle);
      yield* Effect.andThen(advance(6), settle);
      yield* Effect.andThen(resumeQueue(state().recentQueues[0]?.id ?? ""), settle);
      yield* Effect.andThen(advance(6), settle);

      const restarted = yield* openApp(storage);
      yield* settle;
      const queues = [
        ids(restarted.state()),
        ...restarted.state().recentQueues.map(({ trackCount }) => trackCount),
      ];
      // The first two saves are from before anything was replaced.
      expect(queues).toEqual(
        [["1 2 3"], ["1 2 3"], ["a b", 3], ["a b", 3], ["1 2 3", 2]][count - 1] ?? ["1 2 3", 2],
      );
    }
  }),
);

it.effect("tapping an album before the last Queue was found doesn't lose it", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openApp(storage);
    yield* first.core.commands.player.playAlbum(album, 2);
    yield* TestClock.adjust(0);

    const opening = yield* Effect.forkScoped(
      openApp({
        ...storage,
        read: (key) => Effect.delay(storage.read(key), "20 millis"),
      }),
    );
    // Its version has been read, and the Queue hasn't.
    yield* TestClock.adjust("20 millis");
    const { core, state } = yield* Fiber.join(opening);
    const playing = yield* Effect.forkScoped(core.commands.player.playAlbum(others));
    yield* TestClock.adjust("1 second");
    yield* Fiber.join(playing);
    expect(ids(state())).toBe("a b");
    expect(recentIds(state())).toBe("3@0");
  }),
);

it.effect("another account's Queue becomes a Recent Queue that only that account sees", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, connection, state, notice } = yield* openApp(storage);
    const { playAlbum } = core.commands.player;
    yield* playAlbum(longAlbum);
    yield* playAlbum(album, 1);
    connection.setState({ source: { ...emile, username: "Zoé" } });
    yield* TestClock.adjust(0);
    expect(state().recentQueues).toEqual([]);
    expect(notice()).toBeUndefined();
    yield* playAlbum(others);
    yield* TestClock.adjust(0);
    // It isn't this account's, so there is nothing to undo.
    expect(state().recentQueues).toEqual([]);
    expect(notice()).toBeUndefined();

    connection.setState({ source: emile });
    yield* TestClock.adjust(0);
    expect(state().queue).toBeUndefined();
    expect(recentIds(state())).toBe("2@0 1@0");
  }),
);

it.effect("a Recent Queue that was damaged goes with a notice, and what plays goes on", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openApp(storage);
    yield* first.core.commands.player.playAlbum(album);
    yield* first.core.commands.player.playAlbum(others);
    yield* TestClock.adjust(0);
    const { core, player, state, notice } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    yield* playAfterRestart(core);
    const id = state().recentQueues[0]?.id ?? "";
    yield* storage.write([{ area: "places", key: `music/recent-queue/${id}`, value: "{" }]);
    expect(yield* Effect.flip(core.commands.player.resumeQueue(id))).toMatchObject({
      reason: "unavailable",
    });
    expect(state()).toMatchObject({ queue: others, recentQueues: [] });
    expect((yield* player.snapshot).status).toBe("playing");
    expect(notice()).toMatchObject({ type: "recent-queues-unreadable" });
    const restarted = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(restarted.state()).toMatchObject({ queue: others, recentQueues: [] });
  }),
);

it.effect("a double tap counts once, also when something else moves under it", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { core, state } = app;
    const { playAlbum, playShuffled, resumeQueue, playAt, seek } = core.commands.player;
    yield* playAlbum(album, 1);
    yield* seek(30);
    yield* playAlbum(others, 1);
    yield* TestClock.adjust("300 millis");
    yield* playAlbum(others, 1);
    expect(recentIds(state())).toBe("2@30");
    yield* accept(app);
    expect(state().player).toMatchObject({ item: { id: "2" }, positionSeconds: 30 });

    yield* playShuffled(longAlbum);
    yield* playShuffled(longAlbum);
    expect(state().recentQueues).toHaveLength(2);

    // The Queue that was playing is now where the tapped one was, and a Track may be too.
    yield* resumeQueue(state().recentQueues[0]?.id ?? "");
    yield* resumeQueue(state().recentQueues[0]?.id ?? "");
    yield* playAt(0);
    expect(state().player).toMatchObject({ item: { id: "2" }, positionSeconds: 30 });
    yield* TestClock.adjust("1 second");
    yield* playAt(0);
    expect(state().player).toMatchObject({ item: { id: "1" }, positionSeconds: 0 });
  }),
);

it.effect("an Undo goes when the app stops in this tab", () =>
  Effect.gen(function* () {
    const running = yield* Scope.make();
    const { core, notice } = yield* openApp(yield* makePretendStorage).pipe(Scope.provide(running));
    yield* core.commands.player.playAlbum(album);
    yield* core.commands.player.playAlbum(others);
    expect(notice()).toBeDefined();
    yield* Scope.close(running, Exit.void);
    expect(notice()).toBeUndefined();
  }),
);

it.effect("a damaged list of Recent Queues is told once", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    yield* storage.write([{ area: "places", key: "music/recent-queues", value: "[{" }]);
    const { notice, state } = yield* openApp(storage);
    yield* TestClock.adjust(0);
    expect(notice()).toMatchObject({ type: "recent-queues-unreadable" });
    expect(state().recentQueues).toEqual([]);
  }),
);

it.effect("without storage, Undo and Recent Queues work until the app closes", () =>
  Effect.gen(function* () {
    const app = yield* openApp(noStorage);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.core.commands.player.playAlbum(others);
    yield* accept(app);
    expect(ids(app.state())).toBe("1 2 3");
    yield* app.core.commands.player.resumeQueue(app.state().recentQueues[0]?.id ?? "");
    expect(ids(app.state())).toBe("a b");
  }),
);

it.effect("what the server no longer has leaves the Queue around what plays", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const { core, player, state, advance, remove, notice } = yield* openApp(storage);
    yield* core.commands.player.playAlbum(album, 1);
    yield* advance(5);
    yield* remove("1", "elsewhere");
    expect(state().queue).toEqual([album[1], album[2]]);
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      index: 0,
      positionSeconds: 5,
      item: { id: "2" },
    });
    expect(notice()).toBeUndefined();
    expect((yield* openApp(storage)).state().queue).toEqual([album[1], album[2]]);
  }),
);

it.effect("a Track that plays while the server loses it goes on to its end, and then leaves", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.remove("2");
    expect(app.state().queue).toEqual(album);
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Track 2" });
    yield* app.advance(61);
    yield* TestClock.adjust(0);
    expect(app.state().queue).toEqual([album[0], album[2]]);
    expect(yield* app.player.snapshot).toMatchObject({
      status: "playing",
      index: 1,
      positionSeconds: 1,
    });
  }),
);

it.effect("a Track that plays while the server loses it leaves when it is paused", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.remove("2");
    yield* app.advance(5);
    yield* app.core.commands.player.pause;
    yield* TestClock.adjust(0);
    expect(app.state().queue).toEqual([album[0], album[2]]);
    expect(app.state().player).toMatchObject({
      status: "paused",
      index: 1,
      positionSeconds: 0,
      item: { id: "3" },
    });
    yield* app.core.commands.player.play;
    expect(yield* app.player.snapshot).toMatchObject({ status: "playing", item: { id: "3" } });
  }),
);

it.effect("a paused Queue that the server lost altogether goes, with a notice", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage);
    yield* app.core.commands.player.playAlbum(album);
    yield* app.core.commands.player.pause;
    yield* app.remove("1", "2", "3");
    expect(app.state().queue).toBeUndefined();
    expect(app.notice()).toMatchObject({ type: "gone-from-server", title: "Track 1" });
    expect((yield* openApp(storage)).state().queue).toBeUndefined();
  }),
);

it.effect("what the server no longer has leaves the Recent Queues, and an empty one goes", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage);
    const { playAlbum } = app.core.commands.player;
    yield* playAlbum([track("x")]);
    yield* playAlbum(album, 1);
    yield* app.advance(7);
    yield* playAlbum([track("y")]);
    expect(recentIds(app.state())).toBe("2@7 x@0");
    yield* app.remove("x", "1");
    expect(recentIds(app.state())).toBe("2@7");
    expect(app.state().recentQueues).toMatchObject([{ trackCount: 2, place: { index: 0 } }]);

    // Its record keeps its ID, so the next save mustn't remove it.
    yield* app.core.commands.player.pause;
    yield* TestClock.adjust(0);
    const restarted = yield* openApp(storage);
    yield* restarted.core.commands.player.resumeQueue(restarted.state().recentQueues[0]?.id ?? "");
    expect(restarted.state().queue).toEqual([album[1], album[2]]);
    expect(restarted.state().player).toMatchObject({ index: 0, positionSeconds: 7 });
  }),
);

it.effect("a Track that still plays after the server lost it isn't there after a restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* openApp(storage);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.advance(5);
    yield* app.remove("2");
    expect(app.state().queue).toEqual(album);
    // Nothing says that the app is killed.
    const { queue, player } = (yield* openApp(storage)).state();
    expect(queue).toEqual([album[0], album[2]]);
    expect(player).toMatchObject({ index: 1, positionSeconds: 0 });
  }),
);

it.effect("a Track that plays while the server loses it also leaves when more is lost", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.core.commands.player.playAlbum(album, 1);
    yield* app.remove("2");
    yield* app.remove("1");
    expect(app.state().queue).toEqual([album[1], album[2]]);
    yield* app.advance(61);
    yield* TestClock.adjust(0);
    expect(app.state().queue).toEqual([album[2]]);
  }),
);

it.effect("the last Track of the Queue leaves at its end if the server lost it", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    yield* app.core.commands.player.playAlbum(album, 2);
    yield* app.remove("3");
    yield* app.advance(61);
    yield* TestClock.adjust(0);
    expect(app.state().queue).toEqual([album[0], album[1]]);
    expect(app.state().player.status).toBe("ended");
  }),
);

it.effect("a Queue that is replaced while its Track is lost is kept without that Track", () =>
  Effect.gen(function* () {
    const app = yield* openApp(yield* makePretendStorage);
    const { playAlbum } = app.core.commands.player;
    yield* playAlbum(album, 1);
    yield* app.remove("2");
    yield* playAlbum([track("x")]);
    expect(recentIds(app.state())).toBe("3@0");
    expect(app.state().recentQueues).toMatchObject([{ trackCount: 2 }]);
    yield* app.remove("x");
    yield* playAlbum([track("y")]);
    expect(recentIds(app.state())).toBe("3@0");
  }),
);
