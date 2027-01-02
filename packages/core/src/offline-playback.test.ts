import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Random from "effect/Random";
import * as TestClock from "effect/testing/TestClock";

import { episodeOf, media, openDevice, pass, settle, shown } from "./pretend-devices.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { SourceFailure } from "./sources.ts";

const listed = Array.from({ length: 5 }, (_, index) => ({
  id: `t${index}`,
  title: `Track t${index}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
}));
const signal = ["one", "two", "three"].map((id) => episodeOf(id));
const tide = ["ebb", "flow"].map((id) => episodeOf(id, "tide"));

/** A phone, and whether its Sources really answer, whatever it believes about that. */
const openPhone = Effect.fnUntraced(function* (...downloaded: ReadonlyArray<string>) {
  const source: { answers: boolean; delay: number } = { answers: true, delay: 0 };
  const reach = Effect.suspend(() => {
    const answer = source.answers
      ? Effect.void
      : Effect.fail(new SourceFailure({ reason: "unreachable" }));
    // Never at once, because a real player looks it up while it is told to play.
    return Effect.andThen(source.delay > 0 ? Effect.sleep(source.delay) : Effect.yieldNow, answer);
  });
  const here = new Set(downloaded);
  const phone = yield* openDevice(yield* makePretendServerWith(listed), "Pixel 9", {
    music: (music) => ({
      ...music,
      checkReachability: reach,
      resolveTrack: (...track) => Effect.andThen(reach, music.resolveTrack(...track)),
    }),
    spoken: (spoken) => ({
      ...spoken,
      checkReachability: reach,
      readProgress: (item) => Effect.andThen(reach, spoken.readProgress(item)),
    }),
    streamSpoken: () => Effect.as(reach, media),
    episodes: [...signal, ...tide],
    downloaded: here,
  });
  return {
    ...phone,
    source,
    here,
    /** The connection goes, and the phone knows. */
    goOffline: Effect.suspend(() => {
      source.answers = false;
      phone.setReachability("offline");
      return phone.cut;
    }),
    comeBack: Effect.suspend(() => {
      source.answers = true;
      phone.setReachability(undefined);
      return phone.reconnect();
    }),
  };
});

it.effect("the Queue stops at a Track that isn't Downloaded, and offers the next that is", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t3");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 0);
    yield* pass(61, phone);
    expect(shown(phone)).toBe("t1 failed @0");
    expect(phone.state().playbackFailure?.reason).toBe("not-downloaded");
    expect(phone.notice()).toMatchObject({
      type: "playback-stopped",
      reason: "not-downloaded",
      title: "Track t1",
      next: "Track t3",
    });
    expect(phone.state().queue).toEqual(listed);

    yield* phone.actOnNotice;
    expect(shown(phone)).toBe("t3 playing @0");
    expect(phone.state().queue).toEqual(listed);
    expect(phone.notice()).toBeUndefined();
  }),
);

it.effect("without another Download there is only Try again", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 0);
    yield* pass(61, phone);
    expect(phone.notice()).toMatchObject({ reason: "not-downloaded" });
    expect(phone.notice()).not.toHaveProperty("next");
    yield* phone.comeBack;
    yield* phone.actOnNotice;
    expect(shown(phone)).toBe("t1 playing @0");
  }),
);

it.effect("nothing starts when the connection returns, and Play goes on from there", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t3");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 0);
    yield* pass(61, phone);
    yield* phone.comeBack;
    yield* pass(120, phone);
    expect(shown(phone)).toBe("t1 failed @0");
    yield* phone.play;
    yield* pass(1, phone);
    expect(shown(phone)).toBe("t1 playing @1");
    expect(phone.notice()).toBeUndefined();
  }),
);

it.effect("the jump goes around a Queue that repeats, and not around another", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t2");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 2);
    yield* pass(61, phone);
    expect(shown(phone)).toBe("t3 failed @0");
    expect(phone.notice()).not.toHaveProperty("next");
    yield* phone.stepRepeat;
    yield* Effect.ignore(phone.play);
    yield* settle;
    expect(phone.notice()).toMatchObject({ title: "Track t3", next: "Track t0" });
    yield* phone.actOnNotice;
    expect(shown(phone)).toBe("t0 playing @0");
  }),
);

it.effect("the jump follows a shuffled Queue, also as it was changed since", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t1", "t2");
    yield* phone.playTracks(listed, 0);
    yield* phone.toggleShuffle;
    const order = phone.state().queue?.map(({ id }) => id) ?? [];
    expect(order).not.toEqual(listed.map(({ id }) => id));
    // Only the last two of the new order are there.
    phone.here.clear();
    for (const id of order.slice(3)) phone.here.add(id);
    yield* phone.goOffline;
    yield* Effect.ignore(phone.playAt(1));
    yield* settle;
    expect(phone.notice()).toMatchObject({ next: `Track ${order[3]}` });
    yield* phone.move(4, 2);
    yield* phone.actOnNotice;
    expect(shown(phone)).toBe(`${order[4]} playing @0`);
  }).pipe(Random.withSeed("shuffled")),
);

it.effect("a phone that only believes it is offline goes on streaming", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0");
    yield* phone.playTracks(listed, 0);
    phone.setReachability("offline");
    yield* pass(61, phone);
    expect(shown(phone)).toBe("t1 playing @1");
    expect(phone.notice()).toBeUndefined();
  }),
);

it.effect("a phone that doesn't know yet that the Source is away stops in the same way", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t3");
    yield* phone.playTracks(listed, 0);
    phone.source.answers = false;
    yield* pass(61, phone);
    expect(shown(phone)).toBe("t1 failed @0");
    expect(phone.notice()).toMatchObject({ reason: "not-downloaded", next: "Track t3" });
  }),
);

it.effect("what was playing when the connection went offers the same once it gives up", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t3");
    yield* phone.playTracks(listed, 0);
    yield* pass(20, phone);
    yield* phone.goOffline;
    yield* phone.fail("connection");
    yield* settle;
    expect(shown(phone)).toBe("t0 failed @20");
    expect(phone.notice()).toMatchObject({ title: "Track t0", next: "Track t3" });
  }),
);

it.effect("one that couldn't be loaded ahead is what it says, and the next is after that", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t2");
    yield* phone.playTracks(listed, 0);
    yield* pass(59, phone);
    yield* phone.goOffline;
    yield* phone.fail("connection", 1);
    yield* settle;
    expect(phone.notice()).toMatchObject({ title: "Track t1", next: "Track t2" });
    yield* phone.actOnNotice;
    expect(shown(phone)).toBe("t2 playing @0");
  }),
);

it.effect("a browser keeps offering to try again", () =>
  Effect.gen(function* () {
    const browser = yield* openDevice(yield* makePretendServerWith(listed), "Firefox");
    yield* browser.playTracks(listed, 0);
    browser.setReachability("offline");
    yield* browser.fail("connection");
    yield* settle;
    expect(browser.notice()).toMatchObject({ reason: "connection" });
    expect(browser.notice()).not.toHaveProperty("next");
  }),
);

/** Lines up Episodes, and hears one to its end. */
const hearOut = Effect.fnUntraced(function* (
  phone: Effect.Success<ReturnType<typeof openPhone>>,
  id: string,
  ...lined: ReadonlyArray<string>
) {
  for (const episodeId of lined) {
    const found = [...signal, ...tide].find((one) => one.id === episodeId);
    yield* phone.editUpNext({
      kind: "add",
      episode: { id: episodeId, showId: found?.showId ?? "", libraryId: "podcasts" },
      at: "last",
    });
  }
  yield* phone.goOffline;
  yield* phone.playEpisode(id);
  yield* pass(2, phone);
  yield* phone.seek(1795);
  yield* pass(8, phone);
});

it.effect("Up Next stops at an Episode that isn't Downloaded, and stays as it was", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("one", "flow");
    yield* hearOut(phone, "one", "three", "ebb", "flow");
    expect(shown(phone)).toBe("three failed @0");
    expect(phone.upNext()).toEqual(["three", "ebb", "flow"]);
    expect(phone.notice()).toMatchObject({ reason: "not-downloaded", next: "Flow" });
    yield* phone.actOnNotice;
    yield* pass(2, phone);
    expect(shown(phone)).toBe("flow playing @2");
    expect(phone.upNext()).toEqual(["three", "ebb", "flow"]);
  }),
);

it.effect("auto-play stops at the Show's next Episode, and offers a later one", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("one", "three");
    yield* hearOut(phone, "one");
    expect(shown(phone)).toBe("two failed @0");
    expect(phone.notice()).toMatchObject({ title: "Two", next: "Three" });
    yield* phone.actOnNotice;
    yield* pass(2, phone);
    expect(shown(phone)).toBe("three playing @2");
  }),
);

it.effect("after Up Next, the offer goes on with the Show of its last Episode", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("one", "two", "flow");
    yield* hearOut(phone, "one", "ebb");
    expect(shown(phone)).toBe("ebb failed @0");
    expect(phone.notice()).toMatchObject({ next: "Flow" });
  }),
);

it.effect("a Show that doesn't auto-play offers nothing of its own", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("three");
    yield* phone.setAutoPlay("signal", false);
    yield* phone.goOffline;
    yield* Effect.ignore(phone.playEpisode("two"));
    yield* pass(2, phone);
    expect(phone.notice()).toMatchObject({ title: "Two", reason: "not-downloaded" });
    expect(phone.notice()).not.toHaveProperty("next");
  }),
);

it.effect("a Book that isn't Downloaded keeps its Place and says why", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("light");
    yield* phone.playBook("tides");
    yield* pass(30, phone);
    yield* phone.pause;
    yield* phone.goOffline;
    yield* phone.playBook("light");
    yield* pass(2, phone);
    yield* Effect.ignore(phone.playBook("tides"));
    yield* pass(2, phone);
    expect(shown(phone)).toBe("tides failed @30");
    expect(phone.notice()).toMatchObject({ medium: "audiobook", reason: "not-downloaded" });
    expect(phone.notice()).not.toHaveProperty("next");
  }),
);

it.effect("Play on a headset goes on with the next Download, or from there once it can", () =>
  Effect.gen(function* () {
    for (const isBack of [false, true]) {
      const phone = yield* openPhone("t0", "t3");
      yield* phone.goOffline;
      yield* phone.playTracks(listed, 0);
      yield* pass(61, phone);
      if (isBack) yield* phone.comeBack;
      yield* phone.press({ type: "play" });
      yield* pass(1, phone);
      expect(shown(phone)).toBe(isBack ? "t1 playing @1" : "t3 playing @1");
    }
  }),
);

it.effect("Play on a headset does nothing when nothing else is Downloaded", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 0);
    yield* pass(61, phone);
    // Longer than Play waits for an answer.
    phone.source.delay = 5000;
    yield* phone.press({ type: "play" });
    for (let second = 0; second < 5; second += 1) {
      yield* pass(1, phone);
      expect(shown(phone)).toBe("t1 failed @0");
    }
    expect(phone.notice()).toMatchObject({ reason: "not-downloaded" });
  }),
);

it.effect("a sleep timer that ends while the Source is asked leaves it stopped", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("t0", "t3");
    yield* phone.goOffline;
    yield* phone.playTracks(listed, 0);
    yield* phone.setSleepTimer(2);
    yield* pass(61, phone);
    // The Track after this one would have been heard for a minute.
    yield* pass(58, phone);
    phone.source.delay = 2500;
    yield* phone.press({ type: "play" });
    yield* pass(10, phone);
    expect(shown(phone)).toBe("t1 failed @0");
  }),
);

it.effect("a sleep timer that ends between two Episodes stops before the next one", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("one", "two");
    yield* phone.playEpisode("one");
    yield* phone.seek(1741);
    yield* pass(1, phone);
    yield* phone.setSleepTimer(1);
    yield* pass(56, phone);
    // The next one waits a second for the server to say where the next one was left.
    phone.source.delay = 5000;
    // So that the Episode ends half a second before the timer does.
    yield* TestClock.adjust(500);
    yield* phone.seek(1797);
    yield* pass(20, phone);
    expect(shown(phone)).toBe("one ended @1800");
  }),
);

it.effect("what the player says last doesn't hide why it stopped", () =>
  Effect.gen(function* () {
    const phone = yield* openPhone("one", "three");
    yield* phone.playEpisode("one");
    yield* phone.seek(1795);
    // The phone doesn't know yet that the Source is away.
    phone.source.answers = false;
    yield* pass(10, phone);
    expect(shown(phone)).toBe("two failed @0");
    expect(phone.notice()).toMatchObject({ reason: "not-downloaded" });
    expect(phone.state().playbackFailure?.reason).toBe("not-downloaded");
    yield* phone.press({ type: "play" });
    yield* pass(1, phone);
    expect(shown(phone)).toBe("three playing @1");
  }),
);
