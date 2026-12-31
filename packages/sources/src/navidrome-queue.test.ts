import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { expect } from "vite-plus/test";

import { makeNavidrome } from "./index.ts";

/** Every value of each parameter that was sent. */
function readForm(body: string) {
  const params: Record<string, Array<string>> = {};
  for (const part of body.split("&")) {
    const [key = "", value = ""] = part.split("=");
    (params[key] ??= []).push(decodeURIComponent(value));
  }
  return params;
}

/** An account whose server gives each endpoint one reply. */
const signedIn = Effect.fnUntraced(function* (replies: Readonly<Record<string, object>> = {}) {
  const sent: Array<{ readonly endpoint: string; readonly params: ReturnType<typeof readForm> }> =
    [];
  const source = yield* makeNavidrome({
    fetch: ({ url, body }) =>
      Effect.sync(() => {
        const endpoint = /\/rest\/(\w+)/u.exec(Redacted.value(url))?.[1] ?? "";
        if (body) sent.push({ endpoint, params: readForm(Redacted.value(body)) });
        return {
          status: 200,
          body: {
            "subsonic-response": {
              status: "ok",
              type: "navidrome",
              serverVersion: "0.66.0",
              tokenInfo: { username: "Listener" },
              ...replies[endpoint],
            },
          },
        };
      }),
  });
  yield* source.signIn(
    "https://music.example",
    { kind: "api-key", key: Redacted.make("fixture-key") },
    () => Effect.void,
  );
  sent.length = 0;
  return { source, sent };
});

const song = (id: string) => ({ id, title: `Song ${id}`, albumId: "album", duration: 200 });
const changed = "2026-01-02T03:04:05.678Z";
const queueOf = (entry: ReadonlyArray<object>, currentIndex: number) => ({
  getPlayQueueByIndex: {
    playQueueByIndex: {
      entry,
      currentIndex,
      position: 61_500,
      username: "listener",
      changed,
      changedBy: "Soundfold on Pixel 9",
    },
  },
});

it.effect("saves a Queue under the device's name, and everything else under Soundfold's", () =>
  Effect.gen(function* () {
    const { source, sent } = yield* signedIn();
    yield* source.saveQueue({
      trackIds: ["a", "b", "a"],
      index: 2,
      positionSeconds: 61.5004,
      device: "Soundfold on Émile's phone",
    });
    yield* source.reportNowPlaying("a", "Soundfold on Émile's phone", 61.9);
    yield* source.reportStopped("a", "Soundfold on Émile's phone");
    yield* source.reportPlay("a", 1);
    const [queue, playing, stopped, play] = sent;
    expect(queue?.endpoint).toBe("savePlayQueueByIndex");
    expect(queue?.params).toMatchObject({
      id: ["a", "b", "a"],
      currentIndex: ["2"],
      position: ["61500"],
    });
    expect(playing?.params).toMatchObject({ submission: ["false"], position: ["61"] });
    expect(stopped?.params).toMatchObject({ state: ["stopped"], ignoreScrobble: ["true"] });
    expect(sent.map(({ params }) => params.c)).toEqual([
      ["Soundfold on Émile's phone"],
      ["Soundfold on Émile's phone"],
      ["Soundfold on Émile's phone"],
      ["Soundfold"],
    ]);
    expect(play?.params.submission).toEqual(["true"]);
  }),
);

it.effect("reads who saved the Queue last, and where music was in it", () =>
  Effect.gen(function* () {
    const { source } = yield* signedIn(queueOf([song("a"), song("b"), song("a")], 2));
    const queue = yield* source.readQueue;
    expect(queue?.tracks.map(({ id }) => id)).toEqual(["a", "b", "a"]);
    expect(queue).toMatchObject({
      index: 2,
      positionSeconds: 61.5,
      device: "Soundfold on Pixel 9",
      savedAt: Date.parse(changed),
    });
  }),
);

it.effect("a malformed Track in the Queue doesn't move the current one", () =>
  Effect.gen(function* () {
    const broken = { id: "broken" };
    const before = yield* signedIn(queueOf([broken, song("a"), song("b"), broken], 2));
    expect(yield* before.source.readQueue).toMatchObject({
      tracks: [{ id: "a" }, { id: "b" }],
      index: 1,
      positionSeconds: 61.5,
    });
    // Without the Track that it was at, it goes on with the next one from its start.
    const at = yield* signedIn(queueOf([song("a"), broken, song("b")], 1));
    expect(yield* at.source.readQueue).toMatchObject({
      tracks: [{ id: "a" }, { id: "b" }],
      index: 1,
      positionSeconds: 0,
    });
    const last = yield* signedIn(queueOf([song("a"), broken], 1));
    expect(yield* last.source.readQueue).toMatchObject({ index: 0, positionSeconds: 0 });
  }),
);

it.effect("nothing saved, or nothing readable, is no Queue", () =>
  Effect.gen(function* () {
    const empty = yield* signedIn({
      getPlayQueueByIndex: {
        playQueueByIndex: { username: "listener", changed: "0001-01-01T00:00:00Z", changedBy: "" },
      },
    });
    expect(yield* empty.source.readQueue).toBeUndefined();
    const unreadable = yield* signedIn(queueOf([{ id: "broken" }], 0));
    expect(yield* unreadable.source.readQueue).toBeUndefined();
    const none = yield* signedIn();
    expect((yield* Effect.flip(none.source.readQueue)).reason).toBe("invalid-reply");
  }),
);

it.effect("tells what the account's devices play, and not what others do or what is paused", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(1_000_000);
    const entry = { ...song("a"), minutesAgo: 1, playerId: 1, state: "playing" };
    const { source } = yield* signedIn({
      getNowPlaying: {
        nowPlaying: {
          entry: [
            // One at the very start has no position.
            { ...entry, username: "listener", playerName: "Soundfold on Pixel 9" },
            { ...entry, username: "Listener", playerName: "Another app", positionMs: 60_000 },
            {
              ...entry,
              username: "listener",
              playerName: "Fast",
              positionMs: 60_000,
              playbackRate: 2,
            },
            { ...entry, username: "someone", playerName: "Theirs", positionMs: 1 },
            { ...entry, username: "listener", playerName: "Paused", state: "paused" },
            { playerName: "Broken" },
          ],
        },
      },
    });
    expect(yield* source.readNowPlaying).toEqual([
      { trackId: "a", device: "Soundfold on Pixel 9", startedAt: 1_000_000 },
      { trackId: "a", device: "Another app", startedAt: 940_000 },
      { trackId: "a", device: "Fast", startedAt: 970_000 },
    ]);
    const nobody = yield* signedIn({ getNowPlaying: { nowPlaying: {} } });
    expect(yield* nobody.source.readNowPlaying).toEqual([]);
  }),
);
