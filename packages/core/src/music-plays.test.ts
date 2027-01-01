import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { makePretendCovers } from "./covers.ts";
import { startMusicLibrary } from "./music-library.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import { MusicSource, SourceFailure, type Track } from "./sources.ts";

const track: Track = {
  id: "track",
  albumId: "second",
  title: "Track",
  artist: "Artist",
  artistIds: [],
  durationSeconds: 60,
};
const albums = [
  { id: "first", title: "First", artist: "Artist", artistIds: [] },
  { id: "second", title: "Second", artist: "Artist", artistIds: [] },
];

const scenario = Effect.gen(function* () {
  const storage = yield* makePretendStorage;
  const remote = (yield* makePretendServer).music();
  const owner = { address: "https://music.example", username: "fixture" };
  const reports: Array<number> = [];
  let available = true;
  const source = {
    ...remote,
    readScan: Effect.succeed({ trackCount: 1, finishedAt: 1 }),
    readLibrary: Stream.succeed({ tracks: [track], albums, artists: [], unreadable: [] }),
    resolveTrack: () =>
      Effect.succeed({
        files: [{ url: Redacted.make("fixture://track"), durationSeconds: 60 }],
      } as const),
    readLastPlayedAt: (id: string) =>
      Effect.suspend(() =>
        available
          ? remote.readLastPlayedAt(id)
          : Effect.fail(new SourceFailure({ reason: "offline" })),
      ),
    reportPlay: (id: string, playedAt: number) =>
      remote.reportPlay(id, playedAt).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            reports.push(playedAt);
          }),
        ),
      ),
  };
  yield* source.signIn(
    owner.address,
    { kind: "api-key", key: Redacted.make("fixture-key") },
    () => Effect.void,
  );
  const open = Effect.gen(function* () {
    const connection = createStore<SourceStatus>(() => ({
      source: owner,
      storageUnavailable: false,
    }));
    const { advance, player } = yield* makePretendPlayer;
    const library = yield* startMusicLibrary(source, connection, {
      storage,
      openCovers: () => makePretendCovers,
    });
    if (!library.plays) return yield* Effect.die("Missing play reporting");
    const core = yield* startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, source),
      Effect.provideService(MusicOnDevice, {
        deviceName: () => "Pixel 9",
        storage,
        connection,
        covers: library.covers,
        plays: library.plays,
        settings: createStore(() => ({ replayGain: "automatic" as const })),
        notices: yield* makeNotices,
      }),
    );
    yield* Effect.callback<void>((resume) => {
      const check = () => {
        if (library.state.getState().status !== "whole") return;
        stop();
        resume(Effect.void);
      };
      const stop = library.state.subscribe(check);
      check();
      return Effect.sync(stop);
    });
    yield* TestClock.adjust(0);
    return {
      advance,
      commands: core.commands.player,
      recentQueues: () => core.state.getState().recentQueues,
      library,
      refresh: library.plays.refresh,
    };
  });
  return {
    open,
    reports,
    connect: (online: boolean) =>
      Effect.sync(() => {
        available = online;
      }),
  };
});

it.effect("counts audio heard across seeks and counts a repeated Track on each pass", () =>
  Effect.gen(function* () {
    const { open, reports } = yield* scenario;
    const { commands, advance } = yield* open;
    yield* commands.playAlbum([track, track]);
    yield* advance(10);
    yield* commands.seek(40);
    yield* TestClock.adjust(0);
    expect(reports).toEqual([]);
    yield* commands.pause;
    yield* TestClock.adjust("10 minutes");
    expect(reports).toEqual([]);
    yield* commands.play;
    yield* advance(19);
    yield* TestClock.adjust(0);
    expect(reports).toEqual([]);
    yield* advance(1);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);
    yield* advance(30);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(2);
  }),
);

it.effect("a changed Queue goes on counting, and a Track that repeats counts each time", () =>
  Effect.gen(function* () {
    const { open, reports } = yield* scenario;
    const { commands, advance } = yield* open;
    yield* commands.playAlbum([track, track, track, track], 1);
    yield* advance(20);
    yield* commands.remove(0);
    yield* commands.toggleShuffle;
    yield* advance(9);
    yield* TestClock.adjust(0);
    expect(reports).toEqual([]);
    yield* advance(1);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);

    yield* commands.stepRepeat;
    yield* commands.stepRepeat;
    yield* TestClock.adjust("1 minute");
    // Going back isn't another time through.
    yield* advance(25);
    yield* commands.seek(0);
    yield* advance(59);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);
    yield* advance(31);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(2);

    // The next Track starts from nothing when the current one goes.
    yield* commands.skip(1);
    yield* advance(20);
    yield* commands.remove(1);
    yield* advance(29);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(2);
  }),
);

it.effect("a Track in a Queue that is brought back goes on with the same pass", () =>
  Effect.gen(function* () {
    const { open, reports } = yield* scenario;
    const { commands, advance, recentQueues } = yield* open;
    // A second later, because sooner would be a double tap.
    const bringBack = Effect.andThen(
      TestClock.adjust("1 second"),
      Effect.suspend(() => commands.resumeQueue(recentQueues()[0]?.id ?? "")),
    );
    yield* commands.playAlbum([track]);
    yield* advance(20);
    yield* TestClock.adjust(0);
    yield* commands.playAlbum([track, track]);
    yield* bringBack;
    yield* advance(9);
    yield* TestClock.adjust(0);
    expect(reports).toEqual([]);
    yield* advance(1);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);
    // Once it was counted, the rest of it isn't another time through.
    yield* bringBack;
    yield* bringBack;
    yield* advance(30);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);
  }),
);

it.effect(
  "counts four minutes of a long Track and restores an offline play with its original time",
  () =>
    Effect.gen(function* () {
      const { open, reports, connect } = yield* scenario;
      yield* connect(false);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { library, commands, advance } = yield* open;
          expect(library.albums("recently-played").map(({ id }) => id)).toEqual([
            "first",
            "second",
          ]);
          yield* commands.playAlbum([{ ...track, durationSeconds: 600 }]);
          yield* advance(239);
          yield* TestClock.adjust("239 seconds");
          expect(library.albums("recently-played")[0]?.id).toBe("first");
          yield* advance(1);
          yield* TestClock.adjust(0);
          expect(library.albums("recently-played")[0]?.id).toBe("second");
          expect(reports).toEqual([]);
        }),
      );
      yield* TestClock.adjust("1 hour");
      const { library, refresh } = yield* open;
      expect(library.albums("recently-played")[0]?.id).toBe("second");
      yield* connect(true);
      yield* refresh;
      yield* TestClock.adjust(0);
      expect(reports).toEqual([239_000]);
    }),
);

it.effect("resumes the same listening pass across restarts before and after a play counts", () =>
  Effect.gen(function* () {
    const { open, reports } = yield* scenario;
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { commands, advance } = yield* open;
        yield* commands.playAlbum([{ ...track, durationSeconds: 720 }]);
        yield* advance(200);
        yield* TestClock.adjust(0);
        expect(reports).toEqual([]);
      }),
    );
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { commands, advance } = yield* open;
        yield* commands.play;
        yield* advance(40);
        yield* TestClock.adjust(0);
        expect(reports).toHaveLength(1);
      }),
    );
    const { commands, advance } = yield* open;
    yield* commands.play;
    yield* advance(241);
    yield* TestClock.adjust(0);
    expect(reports).toHaveLength(1);
  }),
);
