import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";

import { placeToRecover } from "./listening.ts";
import {
  album,
  type Device,
  episodeOf,
  makeServer,
  openDevice,
  openMortal,
  otherAlbum,
  pass,
  queueOn,
  type Server,
  settle,
  shown,
} from "./pretend-devices.ts";
import {
  type BooksAndShowsSourceService,
  type MusicSourceService,
  SourceFailure,
  type SpokenMedia,
  type UpNextEpisode,
} from "./sources.ts";

const tides = { kind: "book", id: "tides" } as const;
const episodes = ["pilot", "one", "two", "three"].map((id) => episodeOf(id));
const everything = new Set(["1", "2", "3", "4", "tides", "light", ...episodes.map(({ id }) => id)]);
const here = { downloaded: everything, episodes };
const lined = (id: string): UpNextEpisode => ({ id, showId: "signal", libraryId: "podcasts" });
const add = (id: string, at: "first" | "last" = "last") =>
  ({ kind: "add", episode: lined(id), at }) as const;
const remove = (episodeId: string) => ({ kind: "remove", episodeId }) as const;

/** A server, and what it has by now. */
const openServer = Effect.gen(function* () {
  const server = yield* makeServer;
  const [music, spoken] = [server.music(), server.booksAndShows()];
  for (const source of [music, spoken])
    yield* source.signIn(
      "fixture://home",
      { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
      () => Effect.void,
    );
  return {
    server,
    spoken,
    place: (item: SpokenMedia) =>
      Effect.map(spoken.readProgress(item), (progress) =>
        progress?.finished ? "finished" : progress?.positionSeconds,
      ),
    upNext: Effect.map(spoken.readUpNext, (list) => list.map(({ id }) => id)),
  };
});

/** Notes every play that the server hears of, and every Place that it is sent. */
const watched = () => {
  const plays: Array<readonly [id: string, playedAt: number]> = [];
  const places: Array<string> = [];
  return {
    plays,
    places,
    music: (source: MusicSourceService): MusicSourceService => ({
      ...source,
      reportPlay: (id, playedAt) =>
        Effect.suspend(() => {
          plays.push([id, playedAt]);
          return source.reportPlay(id, playedAt);
        }),
    }),
    spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
      ...source,
      saveProgress: (...[item, value]: Parameters<typeof source.saveProgress>) =>
        Effect.suspend(() => {
          places.push(`${item.id} ${value.finished ? "finished" : value.positionSeconds}`);
          return source.saveProgress(item, value);
        }),
    }),
  };
};

/** A phone that left a Place in each Medium before it was killed. */
const leavePlaces = Effect.fnUntraced(function* (server: Server) {
  const phone = yield* openDevice(server, "Pixel 9", here);
  for (const start of [
    phone.playEpisode("pilot"),
    phone.playBook("tides"),
    phone.playAlbum(album, 0),
  ]) {
    yield* start;
    yield* pass(20, phone);
    yield* phone.pause;
  }
  yield* pass(5);
  yield* phone.cut;
  return phone.storage;
});

it.effect("an app that was killed opens offline and plays each Medium from its Place at once", () =>
  Effect.gen(function* () {
    const { server } = yield* openServer;
    for (const medium of ["music", "audiobook", "podcast"] as const) {
      const storage = yield* leavePlaces(server);
      yield* TestClock.adjust("3 hours");
      const phone = yield* openDevice(server, "Pixel 9", { ...here, storage, isOffline: true });
      expect(shown(phone)).toBe("1 paused @20");
      if (medium === "music") yield* phone.press({ type: "play" });
      else yield* phone.resume(medium);
      yield* settle;
      const id = { music: "1 playing @20", audiobook: "tides", podcast: "pilot" }[medium];
      expect(shown(phone)).toContain(id);
      expect(shown(phone)).toContain("playing");
      yield* pass(10, phone);
      expect(shown(phone)).toContain(medium === "music" ? "@30" : "@10");
    }
  }),
);

it.effect("days offline send one Place for each Book and Episode, and each play once", () =>
  Effect.gen(function* () {
    const { server, place } = yield* openServer;
    const storage = yield* leavePlaces(server);
    yield* TestClock.adjust("1 day");
    const { music, spoken, plays, places } = watched();
    const phone = yield* openDevice(server, "Pixel 9", {
      ...here,
      storage,
      music,
      spoken,
      isOffline: true,
    });
    const heardAt: Array<number> = [];
    for (let day = 0; day < 3; day += 1) {
      yield* phone.playBook("tides");
      yield* pass(100, phone);
      yield* phone.playBook("light");
      yield* pass(50, phone);
      yield* phone.playEpisode("one");
      yield* pass(60, phone);
      yield* phone.playAlbum(album, 1);
      yield* pass(240, phone);
      heardAt.push(yield* Clock.currentTimeMillis);
      yield* phone.pause;
      yield* TestClock.adjust("1 day");
    }
    expect([plays, places]).toEqual([[], []]);
    yield* phone.reconnect();
    yield* pass(5);
    expect(places).toHaveLength(3);
    expect(new Set(places.map((one) => one.split(" ")[0]))).toEqual(
      new Set(["light", "one", "tides"]),
    );
    expect(yield* place({ kind: "book", id: "light" })).toBe(90);
    expect(yield* place({ kind: "episode", id: "one", showId: "signal" })).toBe(120);
    expect(plays.map(([id]) => id)).toEqual(["2", "2", "2"]);
    for (const [index, [, playedAt]] of plays.entries())
      expect(Math.abs(playedAt - (heardAt[index] ?? 0))).toBeLessThan(2000);
    expect(queueOn(server)).toBe("Soundfold on Pixel 9: 2 @240");
  }),
);

const recoverable = (device: Device) => {
  const found = placeToRecover(device.state(), tides);
  return found && `${found.device.positionSeconds} or ${found.server.positionSeconds}`;
};

it.effect("a connection that returns just after Play doesn't overwrite another device", () =>
  Effect.gen(function* () {
    const { server, place } = yield* openServer;
    const storage = yield* leavePlaces(server);
    const desk = yield* openDevice(server, "Desk");
    yield* desk.playBook("tides");
    yield* desk.seek(1000);
    yield* pass(10, desk);
    yield* desk.pause;
    yield* pass(1);
    yield* TestClock.adjust("3 hours");
    const phone = yield* openDevice(server, "Pixel 9", { ...here, storage, isOffline: true });
    yield* phone.playBook("tides");
    yield* pass(6, phone);
    yield* phone.reconnect();
    yield* pass(30, phone);
    expect(yield* place(tides)).toBe(1010);
    yield* phone.pause;
    yield* pass(1);
    expect(recoverable(phone)).toMatch(/ or 1010$/u);
  }),
);

it.effect("a device that stopped saving takes over once the listener uses it again", () =>
  Effect.gen(function* () {
    for (const isCut of [false, true]) {
      const { server, place } = yield* openServer;
      const phone = yield* openDevice(server, "Pixel 9", here);
      yield* phone.playBook("tides");
      yield* pass(20, phone);
      const desk = yield* openDevice(server, "Desk");
      yield* desk.playBook("tides");
      yield* desk.seek(1000);
      yield* pass(120, phone, desk);
      expect(yield* place(tides)).toBeGreaterThan(1000);

      if (isCut) yield* phone.cut;
      yield* phone.seek(300);
      yield* pass(5, phone, desk);
      if (isCut) yield* phone.reconnect();
      yield* pass(55, phone, desk);
      const shared = yield* place(tides);
      // Without a connection, it can't know what the other one played meanwhile.
      if (isCut) expect(shared).toBeGreaterThan(1000);
      else expect(shared).toBeLessThan(400);
    }
  }),
);

it.effect("opening the app asks for all progress no more than once for each Source", () =>
  Effect.gen(function* () {
    const { server } = yield* openServer;
    const storage = yield* leavePlaces(server);
    yield* TestClock.adjust("3 hours");
    let reads = 0;
    yield* openDevice(server, "Pixel 9", {
      ...here,
      storage,
      spoken: (source) => ({
        ...source,
        readAllProgress: Effect.suspend(() => {
          reads += 1;
          return source.readAllProgress;
        }),
      }),
    });
    yield* pass(5);
    expect(reads).toBeLessThanOrEqual(2);
  }),
);

it.effect("what is played after opening with a rejected sign-in isn't lost", () =>
  Effect.gen(function* () {
    const { server, place, upNext } = yield* openServer;
    const storage = yield* leavePlaces(server);
    const { music, plays } = watched();
    const first = yield* openDevice(server, "Pixel 9", {
      ...here,
      storage,
      isSignInRejected: true,
    });
    expect(shown(first)).toBe("1 paused @20");
    expect(yield* first.editUpNext(add("one"))).toBe(true);
    yield* first.playAlbum(album, 0);
    yield* pass(245, first);
    yield* first.playBook("tides");
    yield* first.seek(500);
    yield* pass(40, first);
    yield* first.pause;
    yield* pass(1);

    const phone = yield* openDevice(server, "Pixel 9", {
      ...here,
      storage,
      music,
      isSignInRejected: true,
    });
    expect(shown(phone)).toBe("tides paused @540");
    expect(phone.upNext()).toEqual(["one"]);
    yield* phone.signInAgain;
    yield* pass(5);
    expect(yield* place(tides)).toBe(540);
    expect(yield* upNext).toEqual(["one"]);
    expect(plays.map(([id]) => id)).toEqual(["1"]);
  }),
);

it.effect("a sign-in that ran out loses nothing that is played before signing in again", () =>
  Effect.gen(function* () {
    const { server, place, upNext } = yield* openServer;
    const { music, spoken, plays } = watched();
    const phone = yield* openDevice(server, "Pixel 9", { ...here, music, spoken });
    yield* phone.editUpNext(add("one"));
    yield* phone.editUpNext(add("two"));
    yield* phone.rejectSignIn;
    expect(phone.upNext()).toEqual(["one", "two"]);

    yield* phone.playAlbum(album, 0);
    yield* pass(310, phone);
    expect(shown(phone)).toBe("1 playing @310");
    yield* phone.playEpisode("one");
    yield* phone.seek(1795);
    yield* pass(15, phone);
    expect(shown(phone)).toMatch(/^two playing/u);
    expect(yield* phone.editUpNext(add("three"))).toBe(true);
    expect(phone.upNext()).toEqual(["two", "three"]);
    yield* phone.pause;
    expect(plays).toEqual([]);

    yield* phone.signInAgain;
    yield* pass(5);
    expect(plays.map(([id]) => id)).toEqual(["1"]);
    expect(queueOn(server)).toMatch(/^Soundfold on Pixel 9: 1 @310/u);
    expect(yield* place({ kind: "episode", id: "one", showId: "signal" })).toBe("finished");
    expect(yield* upNext).toEqual(["two", "three"]);
  }),
);

it.effect("what a rejected sign-in kept back outlasts the app", () =>
  Effect.gen(function* () {
    const { server, upNext } = yield* openServer;
    const { music, plays } = watched();
    const first = yield* openDevice(server, "Pixel 9", here);
    yield* first.rejectSignIn;
    yield* first.playAlbum(album, 0);
    yield* pass(310, first);
    yield* first.editUpNext(add("one"));
    yield* pass(1);
    // The stored session is tried again at the next start.
    const phone = yield* openDevice(server, "Pixel 9", { ...here, music, storage: first.storage });
    yield* pass(5);
    expect(shown(phone)).toBe("1 paused @310");
    expect(plays.map(([id]) => id)).toEqual(["1"]);
    expect(yield* upNext).toEqual(["one"]);
  }),
);

it.effect("signing in again doesn't overwrite what another device played meanwhile", () =>
  Effect.gen(function* () {
    for (const isPaused of [false, true]) {
      const { server } = yield* openServer;
      const phone = yield* openDevice(server, "Pixel 9", here);
      yield* phone.rejectSignIn;
      yield* phone.playAlbum(album, 0);
      yield* pass(100, phone);
      if (isPaused) yield* phone.pause;
      const desk = yield* openDevice(server, "Desk");
      yield* desk.playAlbum(otherAlbum, 0);
      yield* pass(20, ...(isPaused ? [desk] : [phone, desk]));
      yield* phone.signInAgain;
      yield* pass(40, desk);
      expect(queueOn(server)).toMatch(/^Soundfold on Desk: 3/u);
    }
  }),
);

/** Up Next as two devices left it: the phone without a connection, and the desk with one. */
const editApart = Effect.fnUntraced(function* (
  server: Server,
  options: Parameters<typeof openDevice>[2] = {},
) {
  const phone = yield* openDevice(server, "Pixel 9", { ...here, ...options });
  for (const id of ["pilot", "one", "two"]) yield* phone.editUpNext(add(id));
  yield* pass(1);
  yield* phone.cut;
  yield* phone.editUpNext(add("three", "first"));
  yield* phone.editUpNext({ kind: "move", episodeId: "two", nearId: "three", side: "after" });
  yield* phone.editUpNext(remove("pilot"));
  const desk = yield* openDevice(server, "Desk", here);
  yield* desk.editUpNext(add("desk"));
  yield* desk.editUpNext(remove("one"));
  yield* pass(1);
  return phone;
});
const merged = ["three", "two", "desk"];

it.effect("Up Next changes from offline join those from another device, wherever they stop", () =>
  Effect.gen(function* () {
    for (let steps = 0; steps <= 14; steps += 1) {
      const { server, upNext } = yield* openServer;
      const phone = yield* editApart(server);
      expect(phone.upNext()).toEqual(["three", "two", "one"]);
      yield* phone.reconnect(steps);
      yield* phone.cut;
      yield* pass(5);
      yield* phone.reconnect();
      yield* pass(5);
      expect(yield* upNext, `after ${steps} steps`).toEqual(merged);
      expect(phone.upNext(), `after ${steps} steps`).toEqual(merged);
    }
  }),
);

it.effect("Up Next changes from offline survive an app that is killed at any step", () =>
  Effect.gen(function* () {
    for (let kept = -1; kept <= 5; kept += 1) {
      const { server, upNext } = yield* openServer;
      const mortal = yield* openMortal;
      const first = yield* editApart(server, { storage: mortal.storage });
      mortal.dieAfter(Math.max(0, kept));
      if (kept >= 0) yield* first.reconnect();
      yield* first.cut;
      const phone = yield* openDevice(server, "Pixel 9", { ...here, storage: mortal.left });
      yield* pass(5);
      expect(yield* upNext, `after ${kept} saves`).toEqual(merged);
      expect(phone.upNext(), `after ${kept} saves`).toEqual(merged);
    }
  }),
);

const one = { kind: "episode", id: "one", showId: "signal" } as const;

it.effect("an Episode that ends offline leaves Up Next, also if the app is killed then", () =>
  Effect.gen(function* () {
    for (let kept = 0; kept <= 8; kept += 1) {
      const { server, place, upNext } = yield* openServer;
      const mortal = yield* openMortal;
      const first = yield* openDevice(server, "Pixel 9", { ...here, storage: mortal.storage });
      yield* first.editUpNext(add("three"));
      yield* first.editUpNext(add("one"));
      yield* pass(1);
      yield* first.cut;
      yield* first.playEpisode("one");
      yield* first.seek(1790);
      yield* pass(8, first);
      mortal.dieAfter(kept);
      yield* pass(6, first);
      const isWhole = kept === 8;
      if (isWhole) {
        expect(shown(first)).toMatch(/^three playing/u);
        expect(first.upNext()).toEqual(["three"]);
      }
      const phone = yield* openDevice(server, "Pixel 9", {
        ...here,
        storage: mortal.left,
        isOffline: true,
      });
      // At worst its last seconds are heard again.
      if (phone.state().episode?.id === "one" && phone.state().player.status !== "ended") {
        yield* phone.play;
        yield* pass(45, phone);
        yield* phone.pause;
      }
      yield* phone.reconnect();
      yield* pass(5);
      expect(yield* place(one), `after ${kept} saves`).toBe("finished");
      expect(yield* upNext, `after ${kept} saves`).toEqual(["three"]);
    }
  }),
);

it.effect("a play from offline counts once, wherever the sending stops", () =>
  Effect.gen(function* () {
    for (const how of ["killed", "cut"] as const)
      for (let step = 0; step <= 8; step += 1) {
        const { server } = yield* openServer;
        const { music, plays } = watched();
        const mortal = yield* openMortal;
        const options = { ...here, music };
        const first = yield* openDevice(server, "Pixel 9", {
          ...options,
          storage: mortal.storage,
          isOffline: true,
        });
        yield* first.playAlbum(album, 0);
        yield* pass(245, first);
        yield* first.pause;
        yield* pass(1);
        if (how === "killed") mortal.dieAfter(step);
        yield* first.reconnect(how === "cut" ? step : Infinity);
        yield* first.cut;
        yield* pass(5);
        if (how === "cut") yield* first.reconnect();
        else yield* openDevice(server, "Pixel 9", { ...options, storage: mortal.left });
        yield* pass(5);
        expect(
          plays.map(([id]) => id),
          `${how} after ${step}`,
        ).toEqual(["1"]);
      }
  }),
);

it.effect("a play that the server saves after its reply was lost counts once", () =>
  Effect.gen(function* () {
    const { server } = yield* openServer;
    const counted: Array<string> = [];
    const phone = yield* openDevice(server, "Pixel 9", {
      ...here,
      music: (source) => ({
        ...source,
        reportPlay: (id, playedAt) =>
          Effect.andThen(
            Effect.forkDetach(
              Effect.sleep("500 millis").pipe(
                Effect.andThen(Effect.sync(() => counted.push(id))),
                Effect.andThen(source.reportPlay(id, playedAt)),
              ),
            ),
            Effect.fail(new SourceFailure({ reason: "unreachable" })),
          ),
      }),
    });
    yield* phone.playAlbum(album, 0);
    yield* pass(260, phone);
    expect(counted).toEqual(["1"]);
  }),
);
