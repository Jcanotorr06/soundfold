import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { LastListening, type LastListeningService, startCore } from "./core.ts";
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

const lastTrack = {
  items: [{ id: "last", title: "Last", medium: "music", durationSeconds: 60, gainDb: 0, speed: 1 }],
  start: { index: 0, positionSeconds: 35 },
  capabilities: [],
} as const;

/** A core with nothing loaded, as after Android closed the app. It notes what happens, in order. */
const startIdleCore = Effect.fnUntraced(function* (find: LastListeningService["find"]) {
  const order: string[] = [];
  const note = (name: string) => Effect.sync(() => void order.push(name));
  const { player, press } = yield* makePretendPlayer;
  const heard = yield* Deferred.make<void>();
  const core = yield* startCore.pipe(
    Effect.provideService(Player, {
      ...player,
      prepare: (plan) =>
        Effect.andThen(
          note("prepare"),
          player.prepare({ ...plan, resolve: () => Effect.succeed(silence) }),
        ),
      play: note("play").pipe(
        Effect.andThen(player.play),
        Effect.andThen(Deferred.succeed(heard, undefined)),
      ),
    }),
    Effect.provideService(LastListening, { find: Effect.andThen(note("look for Place"), find) }),
  );
  return { core, player, press, order, heard };
});
const silence = {
  files: [{ url: Redacted.make("fixture://silence"), durationSeconds: 60 }],
} as const;

it.effect("Play with nothing loaded looks for the newest Place before any sound", () =>
  Effect.gen(function* () {
    const { player, press, order, heard } = yield* startIdleCore(
      Effect.as(Effect.sleep("900 millis"), lastTrack),
    );
    yield* press({ type: "play" });
    // An impatient second press changes nothing.
    yield* press({ type: "play" });
    yield* TestClock.adjust("800 millis");
    expect(order).toEqual(["look for Place"]);
    yield* TestClock.adjust("100 millis");
    yield* Deferred.await(heard);
    expect(order).toEqual(["look for Place", "prepare", "play"]);
    expect(yield* player.snapshot).toMatchObject({ status: "playing", positionSeconds: 35 });
  }),
);

it.effect("Pause stops looking for the newest Place", () =>
  Effect.gen(function* () {
    const { core, press, order } = yield* startIdleCore(
      Effect.as(Effect.sleep("900 millis"), lastTrack),
    );
    yield* press({ type: "play" });
    yield* TestClock.adjust("100 millis");
    yield* core.commands.player.pause;
    yield* TestClock.adjust("10 seconds");
    expect(order).toEqual(["look for Place"]);
  }),
);

it.effect("something else chosen meanwhile isn't replaced by the last Place", () =>
  Effect.gen(function* () {
    const { core, player, press, order } = yield* startIdleCore(
      Effect.as(Effect.sleep("900 millis"), lastTrack),
    );
    yield* press({ type: "play" });
    yield* TestClock.adjust("100 millis");
    const chosen = { ...lastTrack.items[0], id: "chosen" };
    yield* core.commands.player.prepare([chosen], { index: 0, positionSeconds: 0 }, []);
    yield* TestClock.adjust("10 seconds");
    expect(order).toEqual(["look for Place", "prepare"]);
    expect((yield* player.snapshot).item?.id).toBe("chosen");
  }),
);

it.effect("the other buttons do nothing while nothing is loaded", () =>
  Effect.gen(function* () {
    const { core, press, order, heard } = yield* startIdleCore(
      Effect.as(Effect.sleep("900 millis"), lastTrack),
    );
    yield* press({ type: "play" });
    yield* press({ type: "next" });
    yield* press({ type: "jump", seconds: 30 });
    yield* TestClock.adjust("100 millis");
    expect(core.state.getState().playbackFailure).toBeUndefined();
    yield* TestClock.adjust("800 millis");
    yield* Deferred.await(heard);
    expect(order).toEqual(["look for Place", "prepare", "play"]);
  }),
);
