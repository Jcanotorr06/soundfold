import { expect, it } from "@effect/vitest";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { currentItem } from "./listening.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { type Medium, Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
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
import { type EpisodeInShow, SpokenOnDevice, type SpokenSettings } from "./spoken-places.ts";
import type { StorageService } from "./storage.ts";

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 600,
});
const album = [track("1"), track("2")];
const otherAlbum = [track("3"), track("4")];

const book = (id: string): Book => ({
  id,
  title: `Book ${id}`,
  authors: ["Author"],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [],
  updatedAt: 1,
});
const books = [book("tides"), book("light")];
const pilot: EpisodeInShow = {
  id: "pilot",
  title: "Pilot",
  showId: "signal",
  durationSeconds: 1800,
  show: { id: "signal", title: "Signal" },
};

const makeServer = makePretendServerWith([...album, ...otherAlbum]);
type Server = Effect.Success<typeof makeServer>;
const MINUTE = 60;

/**
 * Soundfold on one device, with both Sources. Every device is signed in to the same account. It is never
 * closed, because closing it is another thing than killing it.
 */
const openDevice = Effect.fnUntraced(function* (
  server: Server,
  name: string,
  {
    storage: kept,
    music: changeMusic = (source) => source,
    spoken: changeSpoken = (source) => source,
    shelf = createStore<ReadonlyArray<Book>>(() => books),
  }: {
    /** That of an earlier run, to restart it. */
    readonly storage?: StorageService;
    readonly music?: (source: MusicSourceService) => MusicSourceService;
    readonly spoken?: (source: BooksAndShowsSourceService) => BooksAndShowsSourceService;
    /** The Books that the library has by now. */
    readonly shelf?: Pick<ReturnType<typeof makeShelf>, "getState" | "subscribe">;
  } = {},
) {
  const [music, spoken] = [server.music(), server.booksAndShows()];
  for (const source of [music, spoken])
    yield* source.signIn(
      "fixture://home",
      { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
      () => Effect.void,
    );
  const storage = kept ?? (yield* makePretendStorage);
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const connection = createStore<SourceStatus>(() => ({
    source: { address: "fixture://home", username: "fixture" },
    storageUnavailable: false,
  }));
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
  const covers = { shown: () => undefined, load: () => Effect.succeed("device://cover") };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, changeMusic(music)),
    Effect.provideService(BooksAndShowsSource, {
      ...changeSpoken(spoken),
      resolveSpoken: () => Effect.succeed(media),
    }),
    Effect.provideService(MusicOnDevice, {
      connection,
      covers,
      storage,
      settings,
      notices,
      deviceName: () => name,
    }),
    Effect.provideService(SpokenOnDevice, {
      connection,
      library: {
        books: {
          state: shelf,
          covers,
          book: (id) => shelf.getState().find((one) => one.id === id),
          nextInSeries: () => undefined,
          progress: () => undefined,
        },
        shows: {
          state: shelf,
          episode: (id) => (id === pilot.id ? pilot : undefined),
          nextInShow: () => undefined,
          progress: () => undefined,
          followPlaces: () => undefined,
          finished: Stream.empty,
        },
      },
      storage,
      settings,
      notices,
    }),
    Scope.provide(Scope.makeUnsafe()),
  );
  const { player } = core.commands;
  // An empty Queue is read twice.
  yield* TestClock.adjust("1 second");
  return {
    ...device,
    ...player,
    storage,
    state: core.state.getState,
    /** As when the app comes back after a while. */
    lookElsewhere: TestClock.adjust("30 seconds").pipe(
      Effect.andThen(core.lookElsewhere),
      Effect.andThen(TestClock.adjust("1 second")),
    ),
    /** As when a Source can be reached again. */
    lookNow: Effect.andThen(core.lookElsewhere, TestClock.adjust("1 second")),
    notice: () => notices.state.getState().notice,
    actOnNotice: Effect.suspend(() => notices.act(notices.state.getState().notice?.id ?? 0)).pipe(
      Effect.andThen(settle),
    ),
    dismissNotice: Effect.suspend(() =>
      notices.dismiss(notices.state.getState().notice?.id ?? 0),
    ).pipe(Effect.andThen(settle)),
    start: (medium: Medium) =>
      medium === "music"
        ? player.playAlbum(album, 0)
        : medium === "audiobook"
          ? player.playBook("tides")
          : player.playEpisode("pilot"),
  };
});
type Device = Effect.Success<ReturnType<typeof openDevice>>;
const makeShelf = () => createStore<ReadonlyArray<Book>>(() => books);

const settle = TestClock.adjust(0);
/** Time passes for everyone. Those that play go on. */
const pass = (seconds: number, ...devices: ReadonlyArray<Device>) =>
  Effect.forEach(
    Array.from({ length: seconds }),
    () =>
      Effect.andThen(
        TestClock.adjust(1000 - devices.length),
        // Never two at the very same moment, because the server's times have to tell their saves apart.
        Effect.forEach(devices, ({ advance }) =>
          Effect.andThen(advance(1), TestClock.adjust("1 millis")),
        ),
      ),
    { discard: true },
  );

/** What a device shows, in short. */
const shown = (device: Device) => {
  const state = device.state();
  const { status, positionSeconds } = state.player;
  return `${currentItem(state)?.id} ${status} @${positionSeconds}`;
};

const mediums = [
  ["music", "1"],
  ["audiobook", "tides"],
  ["podcast", "pilot"],
] as const;
const back = (medium: Medium, positionSeconds: number) =>
  Math.max(0, medium === "music" ? positionSeconds : positionSeconds - 30);

const pressPlay = (device: Device) =>
  Effect.gen(function* () {
    const playing = yield* Effect.forkChild(device.play, { startImmediately: true });
    yield* settle;
    return playing;
  });

for (const [medium, id] of mediums) {
  it.effect(`an idle device shows the ${medium} of another one, paused at its Place`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const early = yield* openDevice(server, "Firefox");
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.start(medium);
      yield* pass(100, phone);
      yield* phone.pause;
      yield* pass(1);

      const late = yield* openDevice(server, "Desk");
      yield* early.lookElsewhere;
      for (const device of [late, early]) {
        expect(shown(device)).toBe(`${id} paused @100`);
        expect((yield* device.player.snapshot).status).toBe("idle");
        // It never had a Place of its own that it could go back to.
        expect(device.notice()).toBeUndefined();
      }
      yield* pressPlay(late);
      // By now it asks once more, and an empty Queue is read twice.
      yield* TestClock.adjust("1 second");
      expect(shown(late)).toBe(`${id} playing @${back(medium, 100)}`);
    }),
  );

  it.effect(`resuming ${medium} within a minute is instant, and later it checks first`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      let isSlow = false;
      const slowly = <A, E>(read: Effect.Effect<A, E>) =>
        Effect.suspend(() => (isSlow ? Effect.delay(read, "500 millis") : read));
      const phone = yield* openDevice(server, "Pixel 9");
      const desk = yield* openDevice(server, "Desk", {
        music: (source) => ({ ...source, readQueue: slowly(source.readQueue ?? Effect.undefined) }),
        spoken: (source) => ({
          ...source,
          readProgress: (item) => slowly(source.readProgress?.(item) ?? Effect.undefined),
        }),
      });
      yield* desk.start(medium);
      yield* pass(10, desk);
      yield* desk.pause;
      isSlow = true;
      yield* pass(50);
      yield* pressPlay(desk);
      expect(shown(desk)).toBe(`${id} playing @10`);
      yield* desk.pause;
      yield* pass(1);
      isSlow = false;

      yield* phone.start(medium);
      yield* pass(200, phone);
      yield* phone.pause;
      yield* settle;
      isSlow = true;
      const at = (yield* phone.player.snapshot).positionSeconds;
      yield* pressPlay(desk);
      expect(desk.state().isChecking).toBe(true);
      expect((yield* desk.player.snapshot).status).toBe("paused");
      yield* TestClock.adjust("500 millis");
      expect(desk.state().isChecking).toBe(false);
      expect(shown(desk)).toBe(`${id} playing @${back(medium, at)}`);

      const notice = desk.notice();
      expect(notice).toMatchObject({
        type: "continued",
        ...(medium === "music" && { device: "Pixel 9" }),
      });
      isSlow = false;
      yield* pass(59, desk);
      expect(desk.notice()?.id).toBe(notice?.id);
      yield* pass(2, desk);
      expect(desk.notice()).toBeUndefined();
    }),
  );

  it.effect(`the way back in ${medium} leads to the Place on this device, and stays there`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const desk = yield* openDevice(server, "Desk");
      yield* desk.start(medium);
      yield* pass(10, desk);
      yield* desk.pause;
      yield* pass(1);
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.start(medium);
      yield* pass(100, phone);
      yield* phone.pause;
      yield* settle;
      const moved = (yield* phone.player.snapshot).positionSeconds;
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe(`${id} paused @${moved}`);
      expect(desk.notice()?.type).toBe("continued");
      yield* desk.actOnNotice;
      expect(shown(desk)).toBe(`${id} paused @10`);
      yield* pass(MINUTE);
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe(`${id} paused @10`);
      expect(desk.notice()).toBeUndefined();
      yield* desk.play;
      expect(shown(desk)).toBe(`${id} playing @${medium === "music" ? 10 : 0}`);

      // Also when it plays already.
      yield* pass(5, desk);
      yield* desk.pause;
      yield* pass(1);
      yield* phone.lookElsewhere;
      yield* phone.play;
      yield* pass(90, phone);
      yield* phone.pause;
      yield* pass(1);
      const from = desk.state().player.positionSeconds;
      yield* desk.play;
      yield* pass(3, desk);
      expect(desk.state().player.positionSeconds).toBeGreaterThan(from + 30);
      yield* desk.actOnNotice;
      expect(shown(desk)).toBe(`${id} playing @${from}`);
    }),
  );

  it.effect(`a server that is slow or away leaves ${medium} at this device's own Place`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      let how: "well" | "slow" | "away" = "well";
      const away = Effect.fail(new SourceFailure({ reason: "unreachable" }));
      const slowly = <A, R>(read: Effect.Effect<A, SourceFailure, R>) =>
        Effect.suspend(() => (how === "slow" ? Effect.never : how === "away" ? away : read));
      const slow = {
        music: (source: MusicSourceService) => ({
          ...source,
          readQueue: slowly(source.readQueue ?? Effect.undefined),
        }),
        spoken: (source: BooksAndShowsSourceService) => ({
          ...source,
          readAllProgress: slowly(source.readAllProgress),
          readProgress: (item: Parameters<typeof source.readProgress>[0]) =>
            slowly(source.readProgress(item)),
        }),
      };
      const before = yield* openDevice(server, "Desk", slow);
      yield* before.start(medium);
      yield* pass(50, before);
      yield* before.pause;
      yield* pass(1);
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.start(medium);
      yield* pass(100, phone);
      yield* phone.pause;
      yield* pass(1);

      how = "slow";
      // A headset press after the app was killed.
      const desk = yield* openDevice(server, "Desk", { ...slow, storage: before.storage });
      expect(shown(desk)).toBe(`${id} paused @50`);
      yield* desk.press({ type: "play" });
      yield* TestClock.adjust("900 millis");
      expect(desk.state().isChecking).toBe(true);
      expect((yield* desk.player.snapshot).status).toBe("idle");
      yield* TestClock.adjust("100 millis");
      expect(shown(desk)).toBe(`${id} playing @${medium === "music" ? 50 : 40}`);
      expect(desk.notice()).toBeUndefined();

      how = "away";
      const offline = yield* openDevice(server, "Desk", { ...slow, storage: before.storage });
      yield* offline.press({ type: "play" });
      yield* settle;
      expect(offline.state().player.status).toBe("playing");
      expect(offline.state().isChecking).toBe(false);
    }),
  );

  it.effect(`a headset press after the app was killed goes on in the newest ${medium}`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      let isSlow = false;
      const slowly = <A, E>(read: Effect.Effect<A, E>) =>
        Effect.suspend(() => (isSlow ? Effect.delay(read, "1700 millis") : read));
      const change = {
        music: (source: MusicSourceService) =>
          medium === "music"
            ? { ...source, readQueue: slowly(source.readQueue ?? Effect.undefined) }
            : source,
        spoken: (source: BooksAndShowsSourceService) => ({
          ...source,
          readAllProgress: slowly(source.readAllProgress),
        }),
      };
      const before = yield* openDevice(server, "Desk", change);
      yield* before.start(medium);
      yield* pass(50, before);
      yield* before.pause;
      yield* pass(1);
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.start(medium);
      yield* pass(200, phone);
      yield* phone.pause;
      yield* pass(1);
      const { positionSeconds } = yield* phone.player.snapshot;

      isSlow = true;
      // It takes a second to open, so the answer comes 700 ms after the press.
      const desk = yield* openDevice(server, "Desk", { ...change, storage: before.storage });
      yield* desk.press({ type: "play" });
      yield* TestClock.adjust("600 millis");
      expect((yield* desk.player.snapshot).status).toBe("idle");
      yield* TestClock.adjust("100 millis");
      yield* settle;
      expect(shown(desk)).toBe(`${id} playing @${back(medium, positionSeconds)}`);
      expect(desk.notice()?.type).toBe("continued");
    }),
  );

  it.effect(`a device that plays ${medium} isn't changed by another one`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const desk = yield* openDevice(server, "Desk");
      const phone = yield* openDevice(server, "Pixel 9");
      yield* desk.start(medium);
      yield* pass(100, desk);
      yield* phone.start("audiobook");
      yield* phone.seek(1500);
      yield* pass(20, desk, phone);
      yield* desk.lookElsewhere;
      yield* desk.play;
      expect(shown(desk)).toBe(`${id} playing @120`);
      expect(desk.notice()).toBeUndefined();
    }),
  );
}

it.effect("the Medium that was heard last on any device is shown, and the others stay Parked", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.start("podcast");
    yield* pass(20, desk);
    yield* desk.pause;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("audiobook");
    yield* pass(40, phone);
    yield* phone.playAlbum(otherAlbum, 1);
    yield* pass(40, phone);
    yield* phone.pause;
    yield* pass(1);

    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("4 paused @40");
    expect(desk.state().queue?.map(({ id }) => id)).toEqual(["3", "4"]);
    expect(desk.state().parked.map(({ medium }) => medium)).toEqual(["podcast"]);
    // Only the Medium changed, and the Episode is still there.
    expect(desk.notice()).toBeUndefined();

    // What this device heard last wins over what the others heard before.
    yield* desk.resume("podcast");
    yield* pass(10, desk);
    yield* desk.pause;
    yield* pass(1);
    yield* desk.lookElsewhere;
    expect(currentItem(desk.state())?.id).toBe("pilot");
    expect(desk.notice()).toBeUndefined();
  }),
);

it.effect("another Queue or Book is a jump, and the way back brings back this device's own", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.start("audiobook");
    yield* pass(20, desk);
    yield* desk.playAlbum(album, 1);
    yield* pass(15, desk);
    yield* desk.pause;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(5, phone);
    yield* phone.pause;
    yield* pass(1);
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("3 paused @5");
    // More listening there doesn't change where the way back leads.
    yield* phone.next;
    yield* phone.play;
    yield* pass(35, phone);
    yield* phone.pause;
    yield* pass(1);
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("4 paused @35");
    expect(desk.state().recentQueues).toHaveLength(1);
    yield* desk.actOnNotice;
    expect(shown(desk)).toBe("2 paused @15");
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("2 paused @15");

    yield* phone.playBook("light");
    yield* pass(8, phone);
    yield* phone.pause;
    yield* pass(1);
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("light paused @8");
    yield* desk.actOnNotice;
    expect(shown(desk)).toBe("tides paused @20");
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe("tides paused @20");
  }),
);

it.effect("a dismissed notice doesn't come back with the next look", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.start("audiobook");
    yield* pass(5, desk);
    yield* desk.pause;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("audiobook");
    yield* pass(60, phone);
    yield* desk.lookElsewhere;
    yield* desk.dismissNotice;
    yield* pass(60, phone);
    yield* desk.lookElsewhere;
    expect(desk.state().player.positionSeconds).toBeGreaterThan(100);
    expect(desk.notice()).toBeUndefined();
  }),
);

for (const [medium, id] of mediums.slice(1)) {
  it.effect(`of two devices that play the same ${medium}, the one that started later saves`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const source = server.booksAndShows();
      yield* source.signIn(
        "fixture://home",
        { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
        () => Effect.void,
      );
      const saved = Effect.map(
        source.readAllProgress,
        ({ items }) => items.find((item) => item.id === id)?.positionSeconds ?? 0,
      );
      const desk = yield* openDevice(server, "Desk");
      const phone = yield* openDevice(server, "Pixel 9");
      yield* desk.start(medium);
      yield* pass(200, desk);
      yield* phone.start(medium);
      yield* phone.seek(1000);
      yield* pass(60, desk, phone);
      expect(yield* saved).toBeGreaterThan(1040);
      expect(shown(desk)).toBe(`${id} playing @260`);
      // It was the earlier one, so its pause doesn't save either.
      yield* desk.pause;
      yield* pass(20, phone);
      expect(yield* saved).toBeGreaterThan(1060);
      yield* desk.lookElsewhere;
      expect(desk.state().player.positionSeconds).toBeGreaterThan(1060);
      yield* desk.actOnNotice;
      expect(shown(desk)).toBe(`${id} paused @260`);

      // The listener uses it again, so it is the latest.
      yield* desk.play;
      yield* pass(60, desk, phone);
      expect(yield* saved).toBeLessThan(400);
      expect(phone.state().player.status).toBe("playing");
      yield* phone.jump(30);
      yield* pass(30, desk, phone);
      expect(yield* saved).toBeGreaterThan(1000);
    }),
  );
}

for (const [how, isReadable, first] of [
  ["is corrected where it can be read", true, "3"],
  ["otherwise only changes which Medium shows first", false, "tides"],
] as const) {
  it.effect(`a wrong server clock ${how}`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const HOUR = 3_600_000;
      const change = {
        spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
          ...source,
          readAllProgress: Effect.map(source.readAllProgress, ({ items, unreadable }) => ({
            items: items.map((item) => ({ ...item, updatedAt: item.updatedAt + HOUR })),
            unreadable,
          })),
          readProgress: (item) =>
            Effect.map(
              source.readProgress(item),
              (found) => found && { ...found, updatedAt: found.updatedAt + HOUR },
            ),
          ...(isReadable && { clockAhead: Effect.succeed(HOUR) }),
        }),
      };
      const phone = yield* openDevice(server, "Pixel 9", change);
      yield* phone.start("audiobook");
      yield* pass(40, phone);
      yield* phone.playAlbum(otherAlbum, 0);
      yield* pass(40, phone);
      yield* phone.pause;
      yield* pass(1);
      const desk = yield* openDevice(server, "Desk", change);
      expect(currentItem(desk.state())?.id).toBe(first);
      expect(desk.state().player.status).toBe("paused");

      // What was heard here since stays, whatever the clocks say.
      yield* desk.playAlbum(album, 0);
      yield* pass(20, desk);
      yield* desk.pause;
      yield* pass(1);
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe("1 paused @20");

      // The Place is right in any case.
      yield* phone.playBook("tides");
      const { positionSeconds } = yield* phone.player.snapshot;
      yield* pass(40, phone);
      yield* phone.pause;
      yield* pass(1);
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe(`tides paused @${positionSeconds + 40}`);
    }),
  );
}

it.effect("a Book that the library doesn't have yet is shown once it does", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("audiobook");
    yield* pass(40, phone);
    yield* phone.pause;
    yield* pass(1);
    const shelf = makeShelf();
    shelf.setState([], true);
    const desk = yield* openDevice(server, "Desk", { shelf });
    expect(currentItem(desk.state())).toBeUndefined();
    shelf.setState(books, true);
    yield* settle;
    expect(shown(desk)).toBe("tides paused @40");
  }),
);

it.effect("nothing older is shown while the library still loads what was played last", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("music");
    yield* pass(40, phone);
    yield* phone.start("audiobook");
    yield* pass(40, phone);
    yield* phone.pause;
    yield* pass(1);
    const shelf = makeShelf();
    shelf.setState([], true);
    const desk = yield* openDevice(server, "Desk", { shelf });
    expect(currentItem(desk.state())).toBeUndefined();
    shelf.setState(books, true);
    yield* settle;
    expect(shown(desk)).toBe("tides paused @40");
    expect(desk.state().parked).toEqual([]);
  }),
);

it.effect("Pause stops the check, and what the listener chooses meanwhile stays", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const phone = yield* openDevice(server, "Pixel 9");
    let isSlow = false;
    const desk = yield* openDevice(server, "Desk", {
      music: (source) => ({
        ...source,
        readQueue: Effect.suspend(() =>
          Effect.delay(source.readQueue ?? Effect.undefined, isSlow ? "500 millis" : 0),
        ),
      }),
    });
    yield* desk.playAlbum(album, 0);
    yield* pass(10, desk);
    yield* desk.pause;
    yield* pass(1);
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(MINUTE, phone);
    isSlow = true;
    const paused = yield* pressPlay(desk);
    yield* desk.pause;
    yield* Fiber.join(paused);
    yield* pass(1);
    expect(shown(desk)).toBe("1 paused @10");
    expect(desk.state().isChecking).toBe(false);
    const playing = yield* pressPlay(desk);
    yield* desk.seek(100);
    yield* TestClock.adjust("500 millis");
    yield* Fiber.join(playing);
    expect(shown(desk)).toBe("1 playing @100");
  }),
);

/** Answers late, once it is told to. */
const makeSlow = (duration: Duration.Input) => {
  const slow = { is: false };
  const slowly = <A, E>(read: Effect.Effect<A, E>) =>
    Effect.suspend(() => (slow.is ? Effect.delay(read, duration) : read));
  return Object.assign(slow, {
    music: (source: MusicSourceService): MusicSourceService => ({
      ...source,
      readQueue: slowly(source.readQueue ?? Effect.undefined),
    }),
    spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
      ...source,
      readAllProgress: slowly(source.readAllProgress),
      readProgress: (item) => slowly(source.readProgress(item)),
    }),
  });
};

it.effect("a Book that is chosen by name plays, whatever was played last elsewhere", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const slow = makeSlow("1700 millis");
    const before = yield* openDevice(server, "Desk", slow);
    yield* before.start("audiobook");
    yield* pass(50, before);
    yield* before.pause;
    yield* pass(1);
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(40, phone);
    yield* phone.pause;
    yield* pass(1);
    slow.is = true;
    const desk = yield* openDevice(server, "Desk", { ...slow, storage: before.storage });
    expect(shown(desk)).toBe("tides paused @50");
    const playing = yield* Effect.forkChild(desk.playBook("tides"), { startImmediately: true });
    yield* pass(3);
    yield* Fiber.join(playing);
    expect(currentItem(desk.state())?.id).toBe("tides");
    expect(desk.state().player.status).toBe("playing");
  }),
);

for (const status of ["paused", "playing"] as const) {
  it.effect(`the way back to another Book leads to its Place here while ${status}`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const desk = yield* openDevice(server, "Desk");
      yield* desk.start("audiobook");
      yield* pass(20, desk);
      yield* desk.pause;
      yield* pass(1);
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.start("audiobook");
      yield* phone.seek(1000);
      yield* pass(40, phone);
      yield* phone.playBook("light");
      yield* pass(60, phone);
      yield* phone.pause;
      yield* pass(1);
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe("light paused @60");
      if (status === "playing") {
        yield* desk.play;
        yield* pass(1, desk);
      }
      yield* desk.actOnNotice;
      expect(shown(desk)).toBe(`tides ${status} @20`);
      if (status === "playing") {
        yield* pass(1, desk);
        yield* desk.pause;
      }
      yield* pass(2 * MINUTE);
      yield* desk.lookElsewhere;
      expect(currentItem(desk.state())?.id).toBe("tides");
      yield* desk.play;
      expect(shown(desk)).toBe(`tides playing @${status === "playing" ? 11 : 10}`);
    }),
  );
}

it.effect("a server clock that is behind doesn't hide a newer Place in the same Book", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const HOUR = 3_600_000;
    const behind = {
      spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
        ...source,
        readAllProgress: Effect.map(source.readAllProgress, ({ items, unreadable }) => ({
          items: items.map((item) => ({ ...item, updatedAt: item.updatedAt - HOUR })),
          unreadable,
        })),
        readProgress: (item) =>
          Effect.map(
            source.readProgress(item),
            (found) => found && { ...found, updatedAt: found.updatedAt - HOUR },
          ),
        clockAhead: Effect.succeed(-HOUR),
      }),
    };
    const desk = yield* openDevice(server, "Desk", behind);
    const phone = yield* openDevice(server, "Pixel 9", behind);
    yield* desk.start("audiobook");
    yield* pass(60, desk);
    yield* phone.start("audiobook");
    yield* phone.seek(1000);
    yield* pass(60, desk, phone);
    // It has stopped saving by now, so the server never had this.
    yield* desk.pause;
    yield* pass(5 * MINUTE, phone);
    yield* phone.pause;
    yield* pass(1);
    const { positionSeconds } = yield* phone.player.snapshot;
    yield* desk.lookElsewhere;
    expect(shown(desk)).toBe(`tides paused @${positionSeconds}`);
  }),
);

it.effect("a Book that the library lacks doesn't hide a newer Queue at the first Play", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const slow = makeSlow("1700 millis");
    const shelf = makeShelf();
    shelf.setState([], true);
    const before = yield* openDevice(server, "Desk", { ...slow, shelf });
    yield* before.start("music");
    yield* pass(10, before);
    yield* before.pause;
    yield* pass(1);
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(album, 1);
    yield* pass(100, phone);
    yield* phone.playBook("light");
    yield* pass(20, phone);
    yield* phone.pause;
    yield* pass(1);
    slow.is = true;
    const desk = yield* openDevice(server, "Desk", { ...slow, shelf, storage: before.storage });
    yield* pressPlay(desk);
    yield* TestClock.adjust("1 second");
    expect(shown(desk)).toBe("2 playing @100");
    expect(desk.notice()?.type).toBe("continued");
  }),
);

it.effect("a look that failed is made again as soon as a Source can be reached", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    let isAway = false;
    const away = Effect.fail(new SourceFailure({ reason: "unreachable" }));
    const desk = yield* openDevice(server, "Desk", {
      music: (source) => ({
        ...source,
        readQueue: Effect.suspend(() => (isAway ? away : (source.readQueue ?? Effect.undefined))),
      }),
    });
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("music");
    yield* pass(40, phone);
    yield* phone.pause;
    isAway = true;
    yield* desk.lookElsewhere;
    expect(currentItem(desk.state())).toBeUndefined();
    isAway = false;
    yield* desk.lookNow;
    expect(shown(desk)).toBe("1 paused @40");
  }),
);

it.effect("the first Play long after the start asks once more what was played last", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const before = yield* openDevice(server, "Desk");
    yield* before.start("music");
    yield* pass(10, before);
    yield* before.pause;
    yield* pass(1);
    const desk = yield* openDevice(server, "Desk", { storage: before.storage });
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("audiobook");
    yield* pass(2 * MINUTE, phone);
    yield* phone.pause;
    yield* pass(1);
    expect(shown(desk)).toBe("1 paused @10");
    yield* desk.play;
    expect(shown(desk)).toBe("tides playing @90");
  }),
);

it.effect("resuming what is Parked shows as loading while it checks", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const slow = makeSlow("500 millis");
    const desk = yield* openDevice(server, "Desk", slow);
    yield* desk.start("audiobook");
    yield* pass(10, desk);
    yield* desk.start("music");
    yield* pass(5, desk);
    yield* desk.pause;
    yield* pass(1);
    slow.is = true;
    yield* Effect.forkChild(desk.resume("audiobook"), { startImmediately: true });
    yield* settle;
    expect(desk.state().isChecking).toBe(true);
    yield* TestClock.adjust("500 millis");
    expect(desk.state().isChecking).toBe(false);
    expect(currentItem(desk.state())?.id).toBe("tides");
    expect(desk.state().player.status).toBe("playing");
  }),
);
