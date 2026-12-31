import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";

import {
  type Device,
  makeServer,
  openDevice,
  openMortal,
  pass,
  type Server,
  shown,
} from "./pretend-devices.ts";
import { placeToRecover } from "./listening.ts";
import type { BooksAndShowsSourceService, Progress, SpokenMedia } from "./sources.ts";

const HOUR = 3_600_000;
const tides = { kind: "book", id: "tides" } as const;
const pilot = { kind: "episode", id: "pilot", showId: "signal" } as const;
const mediums = [
  ["audiobook", tides],
  ["podcast", pilot],
] as const;

/** What the server has, and a way to change that as another app does. */
const openServer = Effect.gen(function* () {
  const server = yield* makeServer;
  const source = server.booksAndShows();
  yield* source.signIn(
    "fixture://home",
    { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
    () => Effect.void,
  );
  return {
    server,
    saved: (item: SpokenMedia) =>
      Effect.map(source.readProgress(item), (progress) => progress?.positionSeconds),
  };
});

/** Counts what a device sends, and can change what it reads. */
const watched = (change: (progress: Progress) => Progress = (progress) => progress) => {
  const sent: Array<number> = [];
  return {
    sent,
    spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
      ...source,
      readAllProgress: Effect.map(source.readAllProgress, ({ items, unreadable }) => ({
        items: items.map((item) => ({ ...item, ...change(item) })),
        unreadable,
      })),
      readProgress: (item) =>
        Effect.map(source.readProgress(item), (found) => found && change(found)),
      saveProgress: (item, progress) =>
        Effect.suspend(() => {
          sent.push(progress.positionSeconds);
          return source.saveProgress(item, progress);
        }),
    }),
  };
};

const offer = (device: Device, item: SpokenMedia) => {
  const found = placeToRecover(device.state(), item);
  return found && `${found.device.positionSeconds} or ${found.server.positionSeconds}`;
};

/** One device played on without a connection, and another one was used meanwhile. */
const playApart = Effect.fnUntraced(function* (
  server: Server,
  medium: "audiobook" | "podcast",
  options: Parameters<typeof openDevice>[2] = {},
) {
  const desk = yield* openDevice(server, "Desk", options);
  yield* desk.start(medium);
  yield* pass(100, desk);
  yield* desk.cut;
  const phone = yield* openDevice(server, "Pixel 9");
  yield* phone.start(medium);
  yield* phone.seek(1000);
  yield* pass(100, desk, phone);
  yield* phone.pause;
  yield* pass(100, desk);
  return { desk, phone };
});

for (const [medium, item] of mediums) {
  it.effect(`only the latest Place in an ${medium} is sent on reconnecting`, () =>
    Effect.gen(function* () {
      const { server, saved } = yield* openServer;
      const { sent, spoken } = watched();
      const desk = yield* openDevice(server, "Desk", { spoken });
      yield* desk.start(medium);
      yield* pass(20, desk);
      yield* desk.cut;
      yield* pass(200, desk);
      yield* desk.pause;
      yield* pass(60);
      const before = sent.length;
      yield* desk.reconnect();
      expect(sent.slice(before)).toEqual([220]);
      expect(yield* saved(item)).toBe(220);
      expect(shown(desk)).toBe(`${item.id} paused @220`);
      expect(offer(desk, item)).toBeUndefined();
    }),
  );

  it.effect(`an unclear order in an ${medium} keeps the server's Place and offers this one`, () =>
    Effect.gen(function* () {
      const { server, saved } = yield* openServer;
      const { sent, spoken } = watched();
      const { desk } = yield* playApart(server, medium, { spoken });
      yield* desk.pause;
      yield* pass(60);
      const before = sent.length;
      yield* desk.reconnect();
      yield* desk.lookElsewhere;
      expect(sent.slice(before)).toEqual([]);
      expect(yield* saved(item)).toBe(1100);
      expect(shown(desk)).toBe(`${item.id} paused @1100`);
      expect(desk.notice()).toBeUndefined();
      expect(offer(desk, item)).toBe("300 or 1100");

      // It outlasts the app.
      yield* desk.cut;
      const after = yield* openDevice(server, "Desk", { spoken, storage: desk.storage });
      expect(shown(after)).toBe(`${item.id} paused @1100`);
      expect(offer(after, item)).toBe("300 or 1100");
      expect(after.notice()).toBeUndefined();

      yield* after.resumeFromDevice(item);
      expect(shown(after)).toBe(`${item.id} playing @290`);
      yield* pass(10, after);
      expect(offer(after, item)).toBeUndefined();
      yield* after.pause;
      yield* pass(1);
      expect(offer(after, item)).toBeUndefined();
      expect(yield* saved(item)).toBe(300);
    }),
  );
}

it.effect("playing on from the server's Place, or marking as finished, drops the offer", () =>
  Effect.gen(function* () {
    for (const how of ["play", "finish"] as const) {
      const { server, saved } = yield* openServer;
      const { desk } = yield* playApart(server, "audiobook");
      yield* desk.pause;
      yield* pass(60);
      yield* desk.reconnect();
      expect(offer(desk, tides)).toBe("300 or 1100");
      if (how === "finish") yield* desk.markFinished(tides, true);
      else {
        yield* desk.play;
        expect(shown(desk)).toBe("tides playing @1070");
        expect(desk.notice()).toBeUndefined();
        yield* pass(40, desk);
        yield* desk.pause;
      }
      yield* pass(1);
      expect(offer(desk, tides)).toBeUndefined();
      expect(yield* saved(tides)).toBe(how === "finish" ? 3600 : 1110);
    }
  }),
);

it.effect(
  "reconnecting never changes what is playing, and the offer waits until it is paused",
  () =>
    Effect.gen(function* () {
      const { server, saved } = yield* openServer;
      const { desk } = yield* playApart(server, "audiobook");
      yield* desk.reconnect();
      yield* pass(100, desk);
      expect(shown(desk)).toBe("tides playing @400");
      expect(offer(desk, tides)).toBeUndefined();
      expect(yield* saved(tides)).toBe(1100);
      yield* desk.pause;
      yield* pass(1);
      expect(offer(desk, tides)).toBe("400 or 1100");
      expect(yield* saved(tides)).toBe(1100);

      // Playing on here is what the listener does now.
      yield* desk.play;
      yield* pass(10, desk);
      yield* desk.pause;
      yield* pass(1);
      expect(offer(desk, tides)).toBeUndefined();
      expect(yield* saved(tides)).toBe(410);
    }),
);

for (const [where, shift] of [
  ["west of UTC, which are too early", -5 * HOUR],
  ["east of UTC, which are too late", 9 * HOUR],
] as const) {
  it.effect(`times from a server ${where}, settle nothing`, () =>
    Effect.gen(function* () {
      const { server, saved } = yield* openServer;
      let isOther = false;
      // Only what an app sends later is misread.
      const { spoken } = watched((progress) =>
        isOther ? { ...progress, updatedAt: progress.updatedAt + shift } : progress,
      );
      const { desk, phone } = yield* playApart(server, "audiobook", { spoken });
      isOther = true;
      yield* desk.pause;
      yield* pass(60);
      yield* desk.reconnect();
      expect(yield* saved(tides)).toBe(1100);
      expect(offer(desk, tides)).toBe("300 or 1100");

      // What this device sent is known to the server, so any other Place there is newer.
      isOther = false;
      yield* desk.resumeFromDevice(tides);
      yield* pass(10, desk);
      yield* desk.pause;
      yield* pass(1);
      yield* phone.play;
      yield* phone.seek(2000);
      yield* pass(10, phone);
      yield* phone.pause;
      yield* pass(1);
      isOther = true;
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe("tides paused @2010");
    }),
  );
}

it.effect("a Place that doesn't read back as it was sent stays on the device", () =>
  Effect.gen(function* () {
    const { server, saved } = yield* openServer;
    let isIgnoring = false;
    const desk = yield* openDevice(server, "Desk", {
      spoken: (source) => ({
        ...source,
        saveProgress: (...progress) =>
          isIgnoring ? Effect.void : source.saveProgress(...progress),
      }),
    });
    yield* desk.start("audiobook");
    yield* pass(20, desk);
    yield* desk.cut;
    yield* pass(200, desk);
    yield* desk.pause;
    isIgnoring = true;
    yield* desk.reconnect();
    expect(yield* saved(tides)).toBe(20);
    expect(offer(desk, tides)).toBe("220 or 20");
  }),
);

for (const isElsewhere of [false, true]) {
  const what = isElsewhere ? "played elsewhere too" : "played only here";
  it.effect(`a connection lost again at any step loses no Place in a Book ${what}`, () =>
    Effect.gen(function* () {
      for (let steps = 0; steps <= 16; steps += 1) {
        const { server, saved } = yield* openServer;
        const desk = yield* openDevice(server, "Desk");
        yield* desk.start("audiobook");
        yield* pass(20, desk);
        yield* desk.cut;
        yield* pass(200, desk);
        yield* desk.pause;
        if (isElsewhere) {
          const phone = yield* openDevice(server, "Pixel 9");
          yield* phone.start("audiobook");
          yield* phone.seek(1000);
          yield* pass(10, phone);
          yield* phone.pause;
          yield* pass(1);
        }
        yield* desk.reconnect(steps);
        yield* pass(5);
        yield* desk.reconnect();
        expect(yield* saved(tides), `after ${steps} steps`).toBe(isElsewhere ? 1010 : 220);
        expect(offer(desk, tides), `after ${steps} steps`).toBe(
          isElsewhere ? "220 or 1010" : undefined,
        );
      }
    }),
  );

  it.effect(`an app killed at any step after reconnecting loses no Place in a Book ${what}`, () =>
    Effect.gen(function* () {
      // The first one is killed before its connection returns.
      for (let kept = -1; kept <= 4; kept += 1) {
        const { server, saved } = yield* openServer;
        const mortal = yield* openMortal;
        const desk = yield* openDevice(server, "Desk", { storage: mortal.storage });
        yield* desk.start("audiobook");
        yield* pass(20, desk);
        yield* desk.cut;
        yield* pass(200, desk);
        yield* desk.pause;
        yield* pass(1);
        if (isElsewhere) {
          const phone = yield* openDevice(server, "Pixel 9");
          yield* phone.start("audiobook");
          yield* phone.seek(1000);
          yield* pass(10, phone);
          yield* phone.pause;
          yield* pass(1);
        }
        mortal.dieAfter(kept);
        if (kept >= 0) yield* desk.reconnect();
        yield* desk.cut;
        const after = yield* openDevice(server, "Desk", { storage: mortal.left });
        yield* TestClock.adjust("1 second");
        expect(yield* saved(tides), `after ${kept} saves`).toBe(isElsewhere ? 1010 : 220);
        expect(offer(after, tides), `after ${kept} saves`).toBe(
          isElsewhere ? "220 or 1010" : undefined,
        );
      }
    }),
  );
}

it.effect("a press without a connection doesn't win over what was played elsewhere after it", () =>
  Effect.gen(function* () {
    const { server, saved } = yield* openServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.start("audiobook");
    yield* pass(20, desk);
    yield* desk.cut;
    yield* pass(300, desk);
    yield* desk.seek(400);
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.start("audiobook");
    yield* phone.seek(1000);
    yield* pass(30, desk, phone);
    yield* phone.pause;
    yield* pass(5, desk);
    yield* desk.reconnect();
    yield* pass(10, desk);
    expect(yield* saved(tides)).toBe(1030);
    yield* desk.pause;
    yield* pass(1);
    expect(offer(desk, tides)).toBe("445 or 1030");
  }),
);

it.effect(
  "an offer follows what is played elsewhere later, however wrong the server's time is",
  () =>
    Effect.gen(function* () {
      const { server, saved } = yield* openServer;
      let isOther = false;
      const { spoken } = watched((progress) =>
        isOther ? { ...progress, updatedAt: progress.updatedAt - 5 * HOUR } : progress,
      );
      const { desk, phone } = yield* playApart(server, "audiobook", { spoken });
      yield* desk.pause;
      yield* pass(60);
      yield* desk.reconnect();
      expect(offer(desk, tides)).toBe("300 or 1100");
      yield* phone.seek(2000);
      yield* phone.play;
      yield* pass(20, phone);
      yield* phone.pause;
      yield* pass(1);
      isOther = true;
      yield* desk.lookElsewhere;
      expect(offer(desk, tides)).toBe("300 or 2020");
      yield* desk.play;
      expect(shown(desk)).toBe("tides playing @1990");
      expect(yield* saved(tides)).toBe(2020);
    }),
);

it.effect("moving in what is paused keeps the offer, and playing goes on from there", () =>
  Effect.gen(function* () {
    for (const isRestarted of [false, true]) {
      const { server, saved } = yield* openServer;
      const { desk: first } = yield* playApart(server, "audiobook");
      yield* first.pause;
      yield* pass(60);
      yield* first.reconnect();
      if (isRestarted) yield* first.cut;
      const desk = isRestarted
        ? yield* openDevice(server, "Desk", { storage: first.storage })
        : first;
      yield* pass(60);
      yield* desk.lookElsewhere;
      expect(shown(desk)).toBe("tides paused @1100");
      yield* desk.seek(1130);
      yield* pass(90);
      expect(offer(desk, tides)).toBe("300 or 1100");
      expect(yield* saved(tides)).toBe(1100);
      // The first Play of a run asks both servers, and an empty Queue is read twice.
      yield* Effect.forkChild(desk.play);
      yield* pass(1);
      yield* pass(20, desk);
      yield* desk.pause;
      yield* pass(1);
      expect(shown(desk)).toMatch(/^tides paused @11[2-5]/u);
      expect(offer(desk, tides)).toBeUndefined();
      expect(yield* saved(tides)).toBeGreaterThan(1110);
    }
  }),
);

it.effect("the Place on this device resumes without a connection, whatever the server had", () =>
  Effect.gen(function* () {
    const { server } = yield* openServer;
    const { desk, phone } = yield* playApart(server, "audiobook");
    yield* desk.pause;
    yield* pass(60);
    yield* desk.reconnect();
    yield* phone.play;
    yield* phone.seek(2000);
    yield* pass(20, phone);
    yield* phone.pause;
    yield* pass(1);
    yield* desk.lookElsewhere;
    yield* desk.cut;
    yield* desk.resumeFromDevice(tides);
    expect(shown(desk)).toBe("tides playing @290");
  }),
);

it.effect("progress that can't be read says nothing about the Place on the server", () =>
  Effect.gen(function* () {
    const { server, saved } = yield* openServer;
    let isUnreadable = false;
    const desk = yield* openDevice(server, "Desk", {
      spoken: (source) => ({
        ...source,
        readAllProgress: Effect.map(source.readAllProgress, (all) =>
          isUnreadable ? { items: [], unreadable: [tides] } : all,
        ),
      }),
    });
    yield* desk.start("audiobook");
    yield* pass(20, desk);
    yield* desk.cut;
    yield* pass(200, desk);
    yield* desk.pause;
    yield* pass(60);
    isUnreadable = true;
    yield* desk.reconnect();
    expect(offer(desk, tides)).toBeUndefined();
    expect(yield* saved(tides)).toBe(220);
  }),
);
