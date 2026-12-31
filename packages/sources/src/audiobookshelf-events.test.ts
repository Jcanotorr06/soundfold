import { expect, it } from "@effect/vitest";
import type { NetworkFailure, NetworkService, SourceFailure } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { watchLibraries } from "./audiobookshelf-events.ts";

/** One connection, as Audiobookshelf 3.0.1 speaks it. */
const makeConnection = Effect.gen(function* () {
  const toClient = yield* Queue.unbounded<string, NetworkFailure>();
  const sent = yield* Queue.unbounded<string>();
  let url = "";
  const openSocket: NonNullable<NetworkService["openSocket"]> = (address) =>
    Effect.sync(() => {
      url = Redacted.value(address);
      return {
        receive: Queue.take(toClient),
        send: (message) => Effect.asVoid(Queue.offer(sent, message)),
      };
    });
  const say = (message: string) => Queue.offer(toClient, message);
  const watching = yield* Effect.forkScoped(
    watchLibraries(openSocket, "https://home.example/books", "token"),
  );
  yield* say(
    '0{"sid":"a","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
  );
  expect(yield* Queue.take(sent)).toBe("40");
  yield* say('40{"sid":"b"}');
  expect(yield* Queue.take(sent)).toBe('42["auth","token"]');
  return { watching, say, sent, url: () => url };
});
const accepted = '42["init",{"userId":"user","username":"fixture"}]';

it.effect("says when something in the libraries changed, and nothing about the rest", () =>
  Effect.gen(function* () {
    const { watching, say, sent, url } = yield* makeConnection;
    expect(url()).toBe("wss://home.example/books/socket.io/?EIO=4&transport=websocket");
    yield* say(accepted);
    const changes = yield* Fiber.join(watching);
    const heard = yield* Queue.unbounded<string>();
    yield* Effect.forkScoped(Stream.runForEach(changes, () => Queue.offer(heard, "change")));
    for (const name of ["user_item_progress_updated", "playlist_added", "task_started", "log"])
      yield* say(`42${JSON.stringify([name, {}])}`);
    yield* say("42not json");
    yield* say("2");
    // It answered the server's ping, so it had heard all of the above.
    expect(yield* Queue.take(sent)).toBe("3");
    expect(yield* Queue.size(heard)).toBe(0);
    for (const name of ["item_updated", "items_added", "episode_added", "library_removed"]) {
      yield* say(`42${JSON.stringify([name, { id: "x" }])}`);
      expect(yield* Queue.take(heard)).toBe("change");
    }
  }),
);

for (const [name, message, reason] of [
  ["a rejected sign-in", '42["auth_failed",{"message":"Invalid token"}]', "refused"],
  ["a refused connection", '44{"message":"no"}', "refused"],
  ["a connection that the server ends", "41", "unreachable"],
] as const) {
  it.effect(`${name} is a failure`, () =>
    Effect.gen(function* () {
      const { watching, say } = yield* makeConnection;
      yield* say(message);
      const failure: SourceFailure = yield* Effect.flip(Fiber.join(watching));
      expect(failure.reason).toBe(reason);
    }),
  );
}

it.effect("a server that stops saying anything is gone", () =>
  Effect.gen(function* () {
    const { watching, say, sent } = yield* makeConnection;
    yield* say(accepted);
    const changes = yield* Fiber.join(watching);
    const ended = yield* Effect.forkChild(Effect.flip(Stream.runDrain(changes)));
    for (const _ of Array.from({ length: 4 })) {
      yield* TestClock.adjust("25 seconds");
      yield* say("2");
      expect(yield* Queue.take(sent)).toBe("3");
    }
    expect(ended.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust("46 seconds");
    expect((yield* Fiber.join(ended)).reason).toBe("unreachable");
  }),
);
