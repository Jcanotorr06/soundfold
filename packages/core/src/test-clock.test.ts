import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

// Every timing rule in the core is tested this way: the test moves the clock, and nothing waits.
it.effect("a test controls the clock", () =>
  Effect.gen(function* () {
    const sleeping = yield* Effect.forkChild(Effect.as(Effect.sleep("1 hour"), "awake"));
    yield* TestClock.adjust("1 hour");
    expect(yield* Fiber.join(sleeping)).toBe("awake");
  }),
);
