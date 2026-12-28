import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { checkPlayer, ContractViolation } from "./contract-checks.ts";
import { pretendChecks } from "./pretend-checks.ts";
import { makePretendPlayer } from "./pretend-player.ts";

for (const [name, run] of Object.entries(pretendChecks)) {
  it.effect(`the pretend ${name} passes the shared checks`, () => run);
}

it.effect("names the Player check that is waiting for a missing event", () =>
  Effect.gen(function* () {
    const { player, advance } = yield* makePretendPlayer;
    const file = { url: Redacted.make("fixture://audio"), durationSeconds: 60 };
    const checks = yield* Effect.forkChild(
      Effect.flip(
        checkPlayer(player, {
          media: () => ({ files: [file] }),
          finishItem: Effect.flatMap(player.snapshot, ({ positionSeconds }) =>
            advance(file.durationSeconds - positionSeconds),
          ),
          press: () => Effect.void,
        }),
      ),
    );
    yield* TestClock.adjust("1 minute");
    expect(yield* Fiber.join(checks)).toEqual(
      new ContractViolation({ check: "report-remote-play", timedOut: true }),
    );
  }).pipe(Effect.scoped),
);
