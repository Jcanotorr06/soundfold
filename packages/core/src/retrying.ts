import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";

/** For work that goes on trying while the app is open: after a second, then up to five minutes apart. */
export const lessAndLessOften = Schedule.exponential("1 second").pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.minutes(5))),
  ),
);

/** How long until a library is checked again while the app is open. */
const CHECK_EVERY = "3 minutes";

/**
 * Checks a library when its account opens, every few minutes while the app is open, and less and less
 * often while that fails. An app that was started without a screen, such as to look for new Episodes,
 * waits until it is seen.
 */
export const makeLibraryChecks = Effect.gen(function* () {
  const wake = yield* Queue.sliding<void>(1);
  const wakeUp = Effect.asVoid(Queue.offer(wake, undefined));
  let isForeground = true;
  let wasSeen = false;
  let isRunning = false;
  /** Whether the next check has to look, whatever it knows already. It stays so until one succeeds. */
  let isAsked = false;
  /** Those who wait for the next check to end. */
  let waiting: ReadonlyArray<Deferred.Deferred<void>> = [];

  const ask = Effect.suspend(() => {
    isAsked = true;
    return wakeUp;
  });
  const letGo = (those: typeof waiting) =>
    Effect.forEach(those, (one) => Deferred.succeed(one, undefined), { discard: true });
  /**
   * Waits for a reason to check again, and gives whether there was one but time. Time alone is none while
   * nobody sees the app.
   */
  const pause = Effect.fnUntraced(function* (time: Duration.Input) {
    if (Option.isSome(yield* Queue.take(wake).pipe(Effect.timeoutOption(time)))) return true;
    if (isForeground) return false;
    yield* Queue.take(wake);
    return true;
  });

  const untilSeen: Effect.Effect<void> = Effect.suspend(() => {
    wasSeen ||= isForeground;
    return wasSeen || isAsked ? Effect.void : Effect.andThen(Queue.take(wake), untilSeen);
  });

  return {
    /** Tries again now if a check failed, and otherwise checks as it would have later. */
    wake: wakeUp,
    /** Something changed on the server. */
    ask,
    /** Checks everything, and waits until that has succeeded or failed. */
    checkAll: Effect.gen(function* () {
      if (!isRunning) return;
      const done = yield* Deferred.make<void>();
      waiting = [...waiting, done];
      yield* ask;
      yield* Deferred.await(done);
    }),
    setForeground: (visible: boolean) =>
      Effect.suspend(() => {
        const isBack = visible && !isForeground;
        isForeground = visible;
        return isBack ? wakeUp : Effect.void;
      }),
    run: <E>(
      check: (isAsked: boolean) => Effect.Effect<void, E>,
      mayRetry: (error: E) => boolean,
      report: (error: E | undefined) => void,
    ) =>
      Effect.gen(function* () {
        yield* untilSeen;
        let delay = 1000;
        while (true) {
          const [wasAsked, those] = [isAsked, waiting];
          isAsked = false;
          waiting = [];
          const result = yield* Effect.result(check(wasAsked)).pipe(Effect.ensuring(letGo(those)));
          if (Result.isSuccess(result)) {
            report(undefined);
            delay = 1000;
            yield* pause(CHECK_EVERY);
            continue;
          }
          isAsked ||= wasAsked;
          report(result.failure);
          const isWoken = mayRetry(result.failure)
            ? yield* pause(delay)
            : yield* Effect.as(Queue.take(wake), true);
          delay = isWoken ? 1000 : Math.min(delay * 2, 300_000);
        }
      }).pipe(
        Effect.onExit(() =>
          Effect.suspend(() => {
            isRunning = false;
            isAsked = false;
            const those = waiting;
            waiting = [];
            return letGo(those);
          }),
        ),
        (running) =>
          Effect.suspend(() => {
            isRunning = true;
            return running;
          }),
      ),
  };
});
