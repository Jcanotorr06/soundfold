import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { ContractViolation } from "./contract-checks.ts";
import { checkPretendPlayer, pretendChecks } from "./pretend-checks.ts";

for (const [name, run] of Object.entries(pretendChecks)) {
  it.effect(`the pretend ${name} passes the shared checks`, () => run);
}

it.effect("names the Player check that is waiting for a missing event", () =>
  Effect.gen(function* () {
    const checks = yield* Effect.forkChild(Effect.flip(checkPretendPlayer(() => Effect.void)));
    yield* TestClock.adjust("1 minute");
    expect(yield* Fiber.join(checks)).toEqual(
      new ContractViolation({ check: "report-remote-play", timedOut: true }),
    );
  }),
);
