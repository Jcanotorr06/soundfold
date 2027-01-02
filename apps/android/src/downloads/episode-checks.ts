import { logProblem } from "@soundfold/core";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

/** Android keeps this name, so it can't change. */
const CHECK = "new-episodes";

/** Counted from the end of the last one. Android adds to it, mostly while the phone sleeps. */
const MINUTES_BETWEEN = 3 * 60;

/** Tried again at the next start of the app. */
// oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the name of an error.
class ChecksNotPlanned extends Data.TaggedError("ChecksNotPlanned") {}

/** Android starts a check again right after it has stopped it, which it does after 10 minutes. */
const SAME_CHECK_MILLIS = 60 * 60_000;

/**
 * Say at once what a check does. Android starts the app for it without a screen.
 *
 * Expo ends an app that it started 2 seconds after the last check ends, with whatever else the app does by
 * then. So one check stays open until the app is unused, also after Android has stopped it. Any other ends as
 * soon as it is done, and that plans the next.
 */
export const defineEpisodeChecks = (
  check: () => Promise<void>,
  untilUnused: () => Promise<void>,
) => {
  let isHeld = false;
  let startedAt = -Infinity;
  TaskManager.defineTask(CHECK, async () => {
    const now = performance.now();
    if (!isHeld || now - startedAt > SAME_CHECK_MILLIS) {
      startedAt = now;
      await check();
      if (!isHeld) {
        isHeld = true;
        await untilUnused().finally(() => (isHeld = false));
      }
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  });
};

/** Android remembers this, also after a restart of the phone. Asking again changes nothing. */
export const planEpisodeChecks = (isWanted: boolean) =>
  Effect.tryPromise({
    try: () =>
      isWanted
        ? BackgroundTask.registerTaskAsync(CHECK, { minimumInterval: MINUTES_BETWEEN })
        : BackgroundTask.unregisterTaskAsync(CHECK),
    catch: () => new ChecksNotPlanned(),
  }).pipe(Effect.catch((error) => logProblem("downloads.plan-checks", { error })));
