import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { isLastTrack, type ListeningState } from "./listening.ts";
import { MusicOnDevice, type MusicOnDeviceService } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { type PlaybackItem, Player, type PlayerService } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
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
    }),
  );
  return {
    ...device,
    core,
    connection,
    settings,
    items: () => items,
    notice: () => notices.state.getState().notice,
    state: core.state.getState,
  };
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
    yield* core.commands.player.play;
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
    const { shuffleAlbum, playAlbum, toggleShuffle, stepRepeat } = core.commands.player;
    yield* shuffleAlbum(longAlbum);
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
      const { playAlbum, shuffleAlbum, add, remove, toggleShuffle } = core.commands.player;
      yield* playAlbum(longList, 100);
      expect(state().queue).toEqual(longList.slice(100, 5100));
      expect(state().player).toMatchObject({ index: 0, item: { id: "100" } });

      yield* shuffleAlbum(longList);
      expect(new Set(state().queue).size).toBe(5000);
      expect(state().queue?.some(({ id }) => Number(id) >= 5000)).toBe(true);
      yield* toggleShuffle;
      const numbers = state().queue?.map(({ id }) => Number(id)) ?? [];
      expect(numbers.every((number, at) => at === 0 || number > (numbers[at - 1] ?? 0))).toBe(true);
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
    yield* playAlbum(numbered);
    yield* add(numbered.slice(1, 2), "last");
    yield* add(numbered.slice(1, 2), "last");
    expect(gains(state(), items())).toEqual([-6, -6, -6, -6, -3, -3]);

    yield* playAlbum(numbered);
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
