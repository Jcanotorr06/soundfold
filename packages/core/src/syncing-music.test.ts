import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import {
  album,
  type Device,
  makeServer,
  openDevice,
  openMortal,
  otherAlbum,
  pass,
  type Server,
  shown,
} from "./pretend-devices.ts";
import type { MusicSourceService } from "./sources.ts";

/** What the server has, in short. */
const saved = (server: Server) => {
  const last = server.queueSaves().at(-1);
  return last && `${last.device}: ${last.tracks[last.index]?.id} @${last.positionSeconds}`;
};
const recent = (device: Device) =>
  device.state().recentQueues.map(({ track, place }) => `${track.id} @${place.positionSeconds}`);

/** A device that played for a while, and lost its connection for more than a minute before it stopped. */
const playApart = Effect.fnUntraced(function* (
  server: Server,
  options: Parameters<typeof openDevice>[2] = {},
) {
  const desk = yield* openDevice(server, "Desk", options);
  yield* desk.playAlbum(album, 0);
  yield* pass(10, desk);
  yield* desk.cut;
  yield* pass(290, desk);
  yield* desk.pause;
  yield* pass(60);
  return desk;
});

/** As in a browser, which hides the time of a server at another address. */
const withoutClock = (source: MusicSourceService): MusicSourceService => ({
  ...source,
  clockAhead: Effect.undefined,
});

const playOnPhone = Effect.fnUntraced(function* (server: Server) {
  const phone = yield* openDevice(server, "Pixel 9");
  yield* phone.playAlbum(otherAlbum, 0);
  yield* pass(20, phone);
  yield* phone.pause;
  yield* pass(1);
});

it.effect("a Queue that stopped without a connection is saved once it returns", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* playApart(server);
    yield* desk.reconnect();
    expect(saved(server)).toBe("Soundfold on Desk: 1 @300");
    expect(shown(desk)).toBe("1 paused @300");
    const count = server.queueSaves().length;
    yield* pass(600);
    expect(server.queueSaves()).toHaveLength(count);
  }),
);

it.effect("a Queue that was played later elsewhere wins, and every play is still reported", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const source = server.music();
    yield* source.signIn(
      "fixture://home",
      { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
      () => Effect.void,
    );
    const desk = yield* playApart(server);
    yield* playOnPhone(server);
    expect(yield* source.readLastPlayedAt("1")).toBeUndefined();
    yield* desk.reconnect();
    expect(saved(server)).toBe("Soundfold on Pixel 9: 3 @20");
    expect(shown(desk)).toBe("3 paused @20");
    expect(recent(desk)).toEqual(["1 @300"]);
    // When 4 minutes of it were heard, long before the connection returned.
    expect(yield* source.readLastPlayedAt("1")).toBeLessThan(242_000);
  }),
);

it.effect("a Queue that was played earlier elsewhere gives way", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.playAlbum(album, 0);
    yield* pass(10, desk);
    yield* desk.cut;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(20, desk, phone);
    yield* phone.pause;
    yield* pass(200, desk);
    yield* desk.pause;
    yield* pass(60);
    yield* desk.reconnect();
    expect(saved(server)).toMatch(/^Soundfold on Desk: 1 @23/u);
    expect(recent(desk)).toEqual([]);
  }),
);

it.effect("without the server's clock, a Queue from another device is never overwritten", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk", { music: withoutClock });
    yield* desk.playAlbum(album, 0);
    yield* pass(10, desk);
    yield* desk.cut;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(20, desk, phone);
    yield* phone.pause;
    yield* pass(200, desk);
    yield* desk.pause;
    yield* pass(60);
    yield* desk.reconnect();
    expect(saved(server)).toBe("Soundfold on Pixel 9: 3 @20");
    expect(shown(desk)).toMatch(/^1 paused @23/u);
  }),
);

it.effect("reconnecting leaves the music that plays alone, and shares it", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.playAlbum(album, 0);
    yield* pass(10, desk);
    yield* desk.cut;
    yield* pass(100, desk);
    yield* playOnPhone(server);
    yield* desk.reconnect();
    yield* pass(10, desk);
    expect(shown(desk)).toBe("1 playing @120");
    expect(saved(server)).toMatch(/^Soundfold on Desk: 1/u);
  }),
);

for (const isElsewhere of [false, true]) {
  const what = isElsewhere ? "after another device played" : "that nobody else has";
  const expectKept = (server: Server, desk: Device, when: string) => {
    expect(saved(server), when).toBe(
      isElsewhere ? "Soundfold on Pixel 9: 3 @20" : "Soundfold on Desk: 1 @300",
    );
    expect(shown(desk), when).toBe(isElsewhere ? "3 paused @20" : "1 paused @300");
    expect(recent(desk), when).toEqual(isElsewhere ? ["1 @300"] : []);
  };

  it.effect(`a connection lost again at any step loses no Queue ${what}`, () =>
    Effect.gen(function* () {
      for (let steps = 0; steps <= 16; steps += 1) {
        const server = yield* makeServer;
        const desk = yield* playApart(server);
        if (isElsewhere) yield* playOnPhone(server);
        yield* desk.reconnect(steps);
        yield* pass(5);
        yield* desk.cut;
        yield* pass(60);
        yield* desk.reconnect();
        expectKept(server, desk, `after ${steps} steps`);
      }
    }),
  );

  it.effect(`an app killed at any step after reconnecting loses no Queue ${what}`, () =>
    Effect.gen(function* () {
      // The first one is killed before its connection returns.
      for (let kept = -1; kept <= 6; kept += 1) {
        const server = yield* makeServer;
        const mortal = yield* openMortal;
        const desk = yield* playApart(server, { storage: mortal.storage });
        if (isElsewhere) yield* playOnPhone(server);
        mortal.dieAfter(kept);
        if (kept >= 0) yield* desk.reconnect();
        yield* desk.cut;
        const after = yield* openDevice(server, "Desk", { storage: mortal.left });
        yield* pass(1);
        expectKept(server, after, `after ${kept} saves`);
      }
    }),
  );
}

it.effect("music that was killed while it played without a connection is still shared", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.playAlbum(album, 0);
    yield* pass(10, desk);
    yield* desk.cut;
    yield* pass(100, desk);
    const after = yield* openDevice(server, "Desk", { storage: desk.storage });
    expect(shown(after)).toBe("1 paused @110");
    expect(saved(server)).toBe("Soundfold on Desk: 1 @110");
  }),
);

for (const isPaused of [false, true]) {
  const what = isPaused ? "paused before the connection returned" : "that still plays";
  it.effect(`a press without a connection doesn't take over from a later device ${what}`, () =>
    Effect.gen(function* () {
      const server = yield* makeServer;
      const desk = yield* openDevice(server, "Desk");
      yield* desk.playAlbum(album, 0);
      yield* pass(10, desk);
      yield* desk.cut;
      yield* pass(100, desk);
      yield* desk.seek(200);
      yield* pass(100, desk);
      const phone = yield* openDevice(server, "Pixel 9");
      yield* phone.playAlbum(otherAlbum, 0);
      yield* pass(20, desk, phone);
      if (isPaused) yield* desk.pause;
      yield* desk.reconnect();
      yield* pass(40, desk, phone);
      expect(saved(server)).toMatch(/^Soundfold on Pixel 9: 3/u);
      expect(shown(phone)).toMatch(/^3 playing/u);
      if (!isPaused) expect(shown(desk)).toMatch(/^1 playing/u);
    }),
  );
}

it.effect("after a short time without a connection, the Queue that stopped last wins", () =>
  Effect.gen(function* () {
    const server = yield* makeServer;
    const desk = yield* openDevice(server, "Desk");
    yield* desk.playAlbum(album, 0);
    yield* pass(35, desk);
    yield* desk.cut;
    const phone = yield* openDevice(server, "Pixel 9");
    yield* phone.playAlbum(otherAlbum, 0);
    yield* pass(3, desk, phone);
    yield* phone.pause;
    yield* pass(25, desk);
    yield* desk.pause;
    yield* pass(1);
    yield* desk.reconnect();
    yield* pass(10);
    expect(saved(server)).toMatch(/^Soundfold on Desk: 1/u);
    expect(shown(desk)).toMatch(/^1 paused/u);
  }),
);
