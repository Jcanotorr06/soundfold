import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import type { PlaybackItem, PlayerFailure } from "./player.ts";
import { album, type Device, openDevice, pass, settle } from "./pretend-devices.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { SourceFailure } from "./sources.ts";

type Reason = PlayerFailure["reason"];

const listed = Array.from({ length: 5 }, (_, index) => ({
  id: `t${index}`,
  title: `Track t${index}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 600,
}));

/** A device whose files can be broken, and whose Source can say what is wrong. */
const open = Effect.gen(function* () {
  const broken = new Map<string, Reason>();
  const source: { problem?: SourceFailure["reason"]; checks: number; isSlow?: true } = {
    checks: 0,
  };
  const checkReachability = Effect.suspend(() => {
    source.checks += 1;
    const answer = source.problem
      ? Effect.fail(new SourceFailure({ reason: source.problem }))
      : Effect.void;
    return source.isSlow ? Effect.delay(answer, "5 seconds") : answer;
  });
  const device = yield* openDevice(yield* makePretendServerWith([...album, ...listed]), "Pixel 9", {
    music: (music) => ({ ...music, checkReachability }),
    spoken: (spoken) => ({ ...spoken, checkReachability }),
    failsOn: (item: PlaybackItem) => broken.get(item.id),
  });
  return { device, broken, source };
});
const play = (device: Device, from = 0) =>
  Effect.andThen(Effect.ignore(device.playTracks(listed, from)), settle);
const current = (device: Device) => {
  const { player } = device.state();
  return `${player.item?.id} ${player.status} @${player.positionSeconds}`;
};

it.effect("a broken Track is skipped, with one notice", () =>
  Effect.gen(function* () {
    const { device, broken } = yield* open;
    broken.set("t1", "unsupported-media");
    yield* play(device, 1);
    expect(current(device)).toBe("t2 playing @0");
    expect(device.notice()).toMatchObject({ type: "track-skipped", title: "Track t1" });
    // It has been told.
    yield* device.dismissNotice;
    yield* Effect.ignore(device.playAt(1));
    yield* settle;
    expect(current(device)).toBe("t2 playing @0");
    expect(device.notice()).toBeUndefined();
    // Once it plays, the problem is over.
    broken.clear();
    yield* device.playAt(1);
    yield* pass(2, device);
    broken.set("t1", "media-missing");
    yield* Effect.ignore(device.playAt(1));
    yield* settle;
    expect(device.notice()).toMatchObject({ type: "track-skipped" });
  }),
);

it.effect("three broken Tracks in a row stop, with one notice for all of them", () =>
  Effect.gen(function* () {
    const { device, broken } = yield* open;
    for (const id of ["t0", "t1", "t2"]) broken.set(id, "unavailable");
    yield* play(device);
    expect(current(device)).toBe("t2 failed @0");
    expect(device.notice()).toMatchObject({ type: "playback-stopped", reason: "several-broken" });
    yield* TestClock.adjust("10 minutes");
    expect(current(device)).toBe("t2 failed @0");
    yield* device.dismissNotice;
    expect(device.notice()).toBeUndefined();
  }),
);

it.effect("one that plays in between starts the count again", () =>
  Effect.gen(function* () {
    const { device, broken } = yield* open;
    for (const id of ["t0", "t1", "t3"]) broken.set(id, "media-missing");
    yield* play(device);
    expect(current(device)).toBe("t2 playing @0");
    yield* pass(601, device);
    expect(current(device)).toBe("t4 playing @1");
  }),
);

it.effect("a broken last Track ends the Queue", () =>
  Effect.gen(function* () {
    const { device, broken } = yield* open;
    broken.set("t4", "media-missing");
    yield* play(device, 4);
    expect(device.state().player.status).toBe("ended");
    expect(device.notice()).toMatchObject({ type: "track-skipped" });
    // As after any Queue, Play starts it over.
    yield* device.play;
    expect(current(device)).toBe("t0 playing @0");
  }),
);

for (const [problem, reason] of [
  ["sign-in-required", "sign-in-required"],
  ["unreachable", "connection"],
  ["invalid-reply", "connection"],
] as const) {
  it.effect(`nothing is called broken when the Source says ${problem}`, () =>
    Effect.gen(function* () {
      const { device, broken, source } = yield* open;
      broken.set("t0", "unavailable");
      source.problem = problem;
      yield* play(device);
      expect(current(device)).toBe("t0 failed @0");
      expect(device.notice()).toMatchObject({ type: "playback-stopped", reason });
      expect(device.state().playbackFailure?.reason).toBe(reason);
      expect(source.checks).toBe(1);
    }),
  );
}

for (const medium of ["music", "audiobook", "podcast"] as const) {
  it.effect(`a lost connection stops ${medium} at its Place until the listener tries again`, () =>
    Effect.gen(function* () {
      const { device } = yield* open;
      yield* device.start(medium);
      yield* pass(30, device);
      yield* device.fail("connection");
      yield* settle;
      const { item, positionSeconds } = device.state().player;
      expect(device.notice()).toMatchObject({
        type: "playback-stopped",
        reason: "connection",
        medium,
        title: item?.title,
      });
      yield* device.reconnect();
      yield* TestClock.adjust("10 minutes");
      expect(device.state().player).toMatchObject({ status: "failed", positionSeconds });
      yield* device.actOnNotice;
      yield* TestClock.adjust("1 second");
      expect(device.state().player.status).toBe("playing");
      expect(device.state().playbackFailure).toBeUndefined();
      expect(device.notice()).toBeUndefined();
      // The same can happen again, and is then told again.
      yield* pass(5, device);
      yield* device.fail("connection");
      yield* settle;
      expect(device.notice()).toMatchObject({ type: "playback-stopped" });
      // Something else that plays ends it.
      yield* device.start(medium === "music" ? "audiobook" : "music");
      yield* TestClock.adjust("1 second");
      expect(device.notice()?.type).not.toBe("playback-stopped");
    }),
  );
}

for (const medium of ["audiobook", "podcast"] as const) {
  it.effect(`a broken ${medium} stops, keeps its Place and says why`, () =>
    Effect.gen(function* () {
      const { device } = yield* open;
      yield* device.start(medium);
      yield* pass(30, device);
      yield* device.fail("unsupported-media");
      yield* settle;
      expect(device.state().player).toMatchObject({ status: "failed", positionSeconds: 30 });
      expect(device.notice()).toMatchObject({
        type: "playback-stopped",
        reason: "unsupported-media",
        medium,
      });
    }),
  );
}

it.effect("what fails while nothing plays starts nothing and gives no notice", () =>
  Effect.gen(function* () {
    const { device } = yield* open;
    yield* play(device);
    yield* pass(3, device);
    yield* device.pause;
    yield* device.fail("media-missing");
    yield* TestClock.adjust("1 minute");
    expect(current(device)).toBe("t0 failed @3");
    expect(device.notice()).toBeUndefined();
  }),
);

it.effect("what the listener does while the Source is asked wins", () =>
  Effect.gen(function* () {
    for (const other of ["pause", "book"] as const) {
      const { device, broken, source } = yield* open;
      broken.set("t0", "unavailable");
      source.isSlow = true;
      yield* play(device);
      // It isn't broken until the Source has answered.
      expect(device.state().isChecking).toBe(true);
      yield* other === "pause" ? device.pause : device.playBook("tides");
      yield* TestClock.adjust("1 minute");
      expect(device.state().player.item?.id).toBe(other === "pause" ? "t0" : "tides");
      expect(device.state().player.status).toBe(other === "pause" ? "failed" : "playing");
      expect(device.notice()?.type).not.toBe("track-skipped");
    }
  }),
);

it.effect("a Track that breaks as it is loaded ahead is skipped, not the one before it", () =>
  Effect.gen(function* () {
    const { device } = yield* open;
    yield* play(device);
    yield* pass(3, device);
    yield* device.fail("media-missing", 1);
    yield* settle;
    expect(current(device)).toBe("t2 playing @0");
    expect(device.notice()).toMatchObject({ type: "track-skipped", title: "Track t1" });
  }),
);

it.effect("Tracks that break after a moment of sound also count towards three in a row", () =>
  Effect.gen(function* () {
    const { device } = yield* open;
    yield* play(device);
    for (const id of ["t0", "t1", "t2"]) {
      expect(current(device)).toBe(`${id} playing @0`);
      yield* pass(2, device);
      yield* device.fail("unsupported-media");
      yield* settle;
    }
    expect(current(device)).toBe("t2 failed @2");
    expect(device.notice()).toMatchObject({ reason: "several-broken" });
  }),
);

it.effect("a sleep timer still stops the music when a Track is skipped", () =>
  Effect.gen(function* () {
    const { device, source } = yield* open;
    yield* play(device);
    yield* pass(2, device);
    yield* device.setSleepTimer("track");
    yield* device.fail("media-missing");
    yield* settle;
    expect(current(device)).toBe("t1 paused @0");

    // It ends while the Source is asked.
    yield* device.play;
    yield* device.setSleepTimer(1);
    yield* pass(58, device);
    source.isSlow = true;
    yield* device.fail("media-missing");
    yield* TestClock.adjust("1 minute");
    expect(current(device)).toBe("t2 paused @0");
  }),
);

it.effect("one file that the server refuses isn't a rejected sign-in", () =>
  Effect.gen(function* () {
    const { device } = yield* open;
    yield* play(device);
    yield* pass(2, device);
    yield* device.fail("sign-in-required");
    yield* settle;
    expect(current(device)).toBe("t1 playing @0");
    expect(device.notice()).toMatchObject({ type: "track-skipped", title: "Track t0" });
  }),
);

it.effect("a listener who keeps choosing a broken Track isn't stopped", () =>
  Effect.gen(function* () {
    const { device, broken } = yield* open;
    broken.set("t1", "media-missing");
    yield* play(device);
    for (let time = 0; time < 4; time++) {
      yield* Effect.ignore(device.playAt(1));
      yield* settle;
      expect(current(device)).toBe("t2 playing @0");
      yield* pass(2, device);
    }
  }),
);
