import { expect, it } from "@effect/vitest";
import { makeFetchNetwork } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";

import { makeAudiobookshelf, makeNavidrome } from "./index.ts";

/** A server that gives each request the same time, or none if the browser hides it. */
const serverAt = (date: string | null) =>
  makeFetchNetwork(
    () => ({
      response: Promise.resolve({
        status: 500,
        headers: { get: (name) => (name === "date" ? date : null) },
        json: () => Promise.resolve({}),
      }),
      cancel: () => undefined,
    }),
    () => "unreachable",
  );
const credentials = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("fixture-password"),
} as const;

for (const [name, open] of [
  ["Navidrome", makeNavidrome],
  ["Audiobookshelf", makeAudiobookshelf],
] as const) {
  it.effect(`says how far ${name}'s clock is ahead, where a reply has its time`, () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 0, 2, 3, 4, 5, 500));
      const source = yield* open(serverAt("Fri, 02 Jan 2026 04:04:05 GMT"));
      expect(yield* source.clockAhead).toBeUndefined();
      yield* Effect.ignore(source.signIn("https://home.example", credentials, () => Effect.void));
      expect(yield* source.clockAhead).toBe(3_600_000);

      const hidden = yield* open(serverAt(null));
      yield* Effect.ignore(hidden.signIn("https://home.example", credentials, () => Effect.void));
      expect(yield* hidden.clockAhead).toBeUndefined();
    }),
  );
}
