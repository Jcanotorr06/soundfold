import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";

/** For work that goes on trying while the app is open: after a second, then up to five minutes apart. */
export const lessAndLessOften = Schedule.exponential("1 second").pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.minutes(5))),
  ),
);

/** Wakes a library check that's backing off as soon as its Source can be reached again. */
export const makeLibraryRetry = Effect.gen(function* () {
  const wake = yield* Queue.sliding<void>(1);
  return {
    wake: Effect.asVoid(Queue.offer(wake, undefined)),
    run: <E>(
      check: Effect.Effect<void, E>,
      mayRetry: (error: E) => boolean,
      report: (error: E | undefined) => void,
    ) =>
      Effect.gen(function* () {
        let delay = 1000;
        while (true) {
          const result = yield* Effect.result(check);
          if (Result.isSuccess(result)) {
            report(undefined);
            return;
          }
          report(result.failure);
          if (!mayRetry(result.failure)) return;
          const woken = yield* Effect.as(Queue.take(wake), true).pipe(
            Effect.timeoutOrElse({ duration: delay, orElse: () => Effect.succeed(false) }),
          );
          delay = woken ? 1000 : Math.min(delay * 2, 300_000);
        }
      }),
  };
});
