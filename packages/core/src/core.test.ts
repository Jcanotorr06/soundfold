import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { startCore } from "./core.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { BooksAndShowsSource, MusicSource } from "./sources.ts";

it.effect("two cores see one server's Queue across a timed connection cut", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const first = server.music();
    const second = server.music();
    const credentials = { kind: "api-key", key: Redacted.make("fixture-key") } as const;
    yield* first.signIn("fixture://music", credentials, () => Effect.void);
    yield* second.signIn("fixture://music", credentials, () => Effect.void);
    const firstPlayer = yield* makePretendPlayer;
    const secondPlayer = yield* makePretendPlayer;
    const phone = yield* startCore.pipe(
      Effect.provideService(Player, firstPlayer.player),
      Effect.provideService(MusicSource, first),
    );
    const browser = yield* startCore.pipe(
      Effect.provideService(Player, secondPlayer.player),
      Effect.provideService(MusicSource, second),
    );
    const place = { trackIds: ["first"], index: 0, positionSeconds: 17, device: "phone" };
    yield* phone.commands.music.saveQueue(place);
    const original = yield* browser.commands.music.readQueue;
    expect(original).toMatchObject(place);

    yield* server.setOnline(false);
    yield* TestClock.adjust("30 seconds");
    expect(yield* Effect.flip(browser.commands.music.readQueue)).toMatchObject({
      reason: "offline",
    });
    expect(
      yield* Effect.flip(phone.commands.music.saveQueue({ ...place, positionSeconds: 21 })),
    ).toMatchObject({ reason: "offline" });

    yield* server.setOnline(true);
    expect(yield* browser.commands.music.readQueue).toEqual(original);
    yield* browser.commands.music.saveQueue({ ...place, positionSeconds: 25, device: "browser" });
    expect(yield* phone.commands.music.readQueue).toMatchObject({
      device: "browser",
      positionSeconds: 25,
      savedAt: (original?.savedAt ?? 0) + 30_000,
    });
  }),
);

it.effect("a core with only the Books and Shows Source can prepare a Book", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const source = server.booksAndShows();
    yield* source.signIn(
      "fixture://spoken",
      {
        kind: "password",
        username: "fixture",
        password: Redacted.make("fixture-password"),
      },
      () => Effect.void,
    );
    const { player } = yield* makePretendPlayer;
    const core = yield* startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(BooksAndShowsSource, source),
    );
    yield* core.commands.player.prepare(
      [
        {
          id: "book",
          title: "Fixture Book",
          medium: "audiobook",
          durationSeconds: 60,
          gainDb: 0,
          speed: 1,
        },
      ],
      { index: 0, positionSeconds: 35 },
      [],
    );
    yield* core.commands.player.play;
    expect(yield* player.snapshot).toMatchObject({
      status: "playing",
      positionSeconds: 35,
      item: { id: "book" },
    });
    expect(yield* Effect.flip(core.commands.music.readQueue)).toMatchObject({
      _tag: "SourceMissing",
    });
  }),
);

it.effect("stopping the core pauses what is playing", () =>
  Effect.gen(function* () {
    const server = yield* makePretendServer;
    const source = server.music();
    yield* source.signIn(
      "fixture://music",
      { kind: "api-key", key: Redacted.make("fixture-key") },
      () => Effect.void,
    );
    const { player } = yield* makePretendPlayer;
    const running = yield* Scope.make();
    const core = yield* startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, source),
      Scope.provide(running),
    );
    const track = (yield* Stream.runCollect(source.readLibrary))[0]?.tracks[0];
    if (!track) return expect.fail("The pretend server has Tracks.");
    yield* core.commands.player.prepare(
      [{ ...track, medium: "music", gainDb: 0, speed: 1 }],
      { index: 0, positionSeconds: 0 },
      [],
    );
    yield* core.commands.player.play;
    expect((yield* player.snapshot).status).toBe("playing");
    yield* Scope.close(running, Exit.void);
    expect((yield* player.snapshot).status).toBe("paused");
  }),
);

it.effect("a headset can pause while playing still waits for the connection", () =>
  Effect.gen(function* () {
    const { player, press } = yield* makePretendPlayer;
    const pausedAt = yield* Deferred.make<void>();
    const core = yield* startCore.pipe(
      Effect.provideService(Player, {
        ...player,
        play: Effect.never,
        pause: Effect.asVoid(Deferred.succeed(pausedAt, undefined)),
      }),
    );
    yield* Effect.forkScoped(core.commands.player.play);
    yield* press({ type: "play" });
    yield* press({ type: "pause" });
    yield* Deferred.await(pausedAt);
  }),
);
